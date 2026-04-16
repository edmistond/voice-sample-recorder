// AudioWorklet processor for raw PCM capture with pre-roll buffer
const PROCESSOR_CODE = `
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.stopping = false;
    this.preRollBuffer = [];
    this.preRollDuration = 0.2; // 200ms
    this.postRollDuration = 0.3; // 300ms
    this.postRollSamplesRemaining = 0;
    this.recordedBuffers = [];
    this.sampleRate = 48000;
    this.maxPreRollSamples = 0;
    this.hasSentComplete = false;

    this.port.onmessage = (event) => {
      if (event.data.command === 'start') {
        this.sampleRate = event.data.sampleRate || 48000;
        this.maxPreRollSamples = Math.floor(this.sampleRate * this.preRollDuration);
        this.recording = true;
        this.stopping = false;
        this.hasSentComplete = false;
        this.postRollSamplesRemaining = 0;
        // Include pre-roll buffer
        this.recordedBuffers = [...this.preRollBuffer];
        this.preRollBuffer = [];
        this.port.postMessage({ command: 'started' });
      } else if (event.data.command === 'stop') {
        this.stopping = true;
        this.postRollSamplesRemaining = Math.floor(this.sampleRate * this.postRollDuration);
      }
    };
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const channel = input[0];
    const floatData = new Float32Array(channel);

    if (this.recording) {
      // Always capture while recording or stopping
      this.recordedBuffers.push(new Float32Array(floatData));

      if (this.stopping) {
        this.postRollSamplesRemaining -= channel.length;

        if (this.postRollSamplesRemaining <= 0 && !this.hasSentComplete) {
          this.hasSentComplete = true;
          this.recording = false;
          this.stopping = false;

          // Concatenate all buffers
          const totalLength = this.recordedBuffers.reduce((sum, buf) => sum + buf.length, 0);
          const result = new Float32Array(totalLength);
          let offset = 0;
          for (const buf of this.recordedBuffers) {
            result.set(buf, offset);
            offset += buf.length;
          }

          console.log('[Worklet] Sending complete message with', result.length, 'samples');
          this.port.postMessage({
            command: 'complete',
            buffer: result.buffer,
            sampleRate: this.sampleRate
          }, [result.buffer]); // Transfer buffer ownership

          this.recordedBuffers = [];
        }
      }
    } else {
      // Not recording - maintain pre-roll buffer
      this.preRollBuffer.push(new Float32Array(floatData));
      const totalSamples = this.preRollBuffer.reduce((sum, buf) => sum + buf.length, 0);
      while (totalSamples > this.maxPreRollSamples && this.preRollBuffer.length > 0) {
        this.preRollBuffer.shift();
      }
    }

    return true;
  }
}

registerProcessor('recorder-processor', RecorderProcessor);
`;

let audioContext: AudioContext | null = null;
let mediaStream: MediaStream | null = null;
let workletNode: AudioWorkletNode | null = null;
let onDataCallback: ((buffer: Float32Array, sampleRate: number) => void) | null = null;
let isInitializing = false;

export async function initAudio(onData: (buffer: Float32Array, sampleRate: number) => void): Promise<boolean> {
  // Prevent concurrent initialization
  if (isInitializing) {
    console.log('[Audio] Already initializing, waiting...');
    while (isInitializing) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    // Return current state after waiting
    return workletNode !== null;
  }

  // If already initialized, just update callback and re-attach handler
  if (workletNode && audioContext) {
    console.log('[Audio] Already initialized, updating callback');
    onDataCallback = onData;
    // Re-attach the message handler to capture the new callback reference
    workletNode.port.onmessage = (event) => {
      console.log('[Audio] Message from worklet:', event.data.command, 'callback is:', onDataCallback ? 'set' : 'null');
      if (event.data.command === 'complete') {
        console.log('[Audio] Received complete, buffer length:', event.data.buffer?.byteLength);
        if (onDataCallback) {
          const arrayBuffer = event.data.buffer;
          const floatArray = new Float32Array(arrayBuffer);
          console.log('[Audio] Calling callback with', floatArray.length, 'samples');
          onDataCallback(floatArray, event.data.sampleRate || audioContext!.sampleRate);
        } else {
          console.error('[Audio] No callback registered!');
        }
      }
    };
    return true;
  }

  isInitializing = true;

  try {
    // Clean up any previous state (don't set callback until after cleanup)
    cleanupAudio();

    // Get microphone with disabled processing
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    const track = mediaStream.getAudioTracks()[0];
    const settings = track.getSettings();
    const sampleRate = settings.sampleRate || 48000;
    console.log('[Audio] Mic settings:', settings);

    // Create audio context at native sample rate
    audioContext = new AudioContext({
      sampleRate: sampleRate
    });

    // Resume audio context (may be suspended until user interaction)
    if (audioContext.state === 'suspended') {
      console.log('[Audio] Resuming suspended context...');
      await audioContext.resume();
    }

    // Now set the callback (after cleanup is done)
    onDataCallback = onData;

    // Create worklet from inline code
    const blob = new Blob([PROCESSOR_CODE], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);

    try {
      console.log('[Audio] Loading worklet module...');
      await audioContext.audioWorklet.addModule(url);
      console.log('[Audio] Worklet module loaded successfully');
    } catch (err) {
      console.error('[Audio] Failed to load worklet module:', err);
      throw err;
    } finally {
      URL.revokeObjectURL(url);
    }

    // Create worklet node
    console.log('[Audio] Creating AudioWorkletNode...');
    workletNode = new AudioWorkletNode(audioContext, 'recorder-processor');
    console.log('[Audio] Worklet node created successfully');

    // Handle messages from worklet
    workletNode.port.onmessage = (event) => {
      console.log('[Audio] Message from worklet:', event.data.command, 'callback is:', onDataCallback ? 'set' : 'null');
      if (event.data.command === 'complete') {
        console.log('[Audio] Received complete, buffer length:', event.data.buffer?.byteLength);
        if (onDataCallback) {
          // The buffer is transferred as an ArrayBuffer
          const arrayBuffer = event.data.buffer;
          const floatArray = new Float32Array(arrayBuffer);
          console.log('[Audio] Calling callback with', floatArray.length, 'samples');
          onDataCallback(floatArray, event.data.sampleRate || sampleRate);
        } else {
          console.error('[Audio] No callback registered! This is a bug - callback was nulled out.');
        }
      }
    };

    // Create source and connect
    const source = audioContext.createMediaStreamSource(mediaStream);
    source.connect(workletNode);
    // Don't connect to destination - we're just recording

    console.log('[Audio] Initialization complete');
    return true;
  } catch (err) {
    console.error('[Audio] Failed to initialize:', err);
    cleanupAudio();
    return false;
  } finally {
    isInitializing = false;
  }
}

export function startRecording(): void {
  if (workletNode) {
    console.log('[Audio] Starting recording...');
    workletNode.port.postMessage({
      command: 'start',
      sampleRate: audioContext?.sampleRate || 48000
    });
  } else {
    console.error('[Audio] Cannot start - worklet not initialized');
  }
}

export function stopRecording(): void {
  if (workletNode) {
    console.log('[Audio] Stopping recording...');
    workletNode.port.postMessage({ command: 'stop' });
  } else {
    console.error('[Audio] Cannot stop - worklet not initialized');
  }
}

export function cleanupAudio(): void {
  console.log('[Audio] Cleaning up... callback was:', onDataCallback ? 'set' : 'null');
  if (workletNode) {
    workletNode.port.close();
    workletNode.disconnect();
    workletNode = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach(track => track.stop());
    mediaStream = null;
  }
  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
  onDataCallback = null;
}

export async function enumerateDevices(): Promise<MediaDeviceInfo[]> {
  return await navigator.mediaDevices.enumerateDevices();
}
