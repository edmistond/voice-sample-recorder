package handlers

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/oklog/ulid/v2"
	"voice-recorder/db"
)

const (
	MinDuration       = 0.5   // seconds
	MaxDuration       = 30.0  // seconds
	MinRMS            = 0.001 // normalized
	ClippingThreshold = 0.95  // proportion of samples at max
)

type ValidationResult struct {
	Duration      float64  `json:"duration_seconds"`
	RMSEnergy     float64  `json:"rms_energy"`
	PeakAmplitude float64  `json:"peak_amplitude"`
	Issues        []string `json:"issues"`
	Accepted      bool     `json:"accepted"`
}

type RecordingResponse struct {
	RecordingID string           `json:"recording_id"`
	Status      string           `json:"status"`
	Validation  ValidationResult `json:"validation"`
}

func UploadRecording(w http.ResponseWriter, r *http.Request) {
	log.Printf("[Upload] Starting upload processing")

	// Parse multipart form (max 10MB)
	if err := r.ParseMultipartForm(10 << 20); err != nil {
		log.Printf("[Upload] Failed to parse form: %v", err)
		http.Error(w, "Failed to parse form", http.StatusBadRequest)
		return
	}

	promptID := r.FormValue("prompt_id")
	sessionID := r.FormValue("session_id")
	log.Printf("[Upload] prompt_id=%s, session_id=%s", promptID, sessionID)

	if promptID == "" || sessionID == "" {
		http.Error(w, "prompt_id and session_id required", http.StatusBadRequest)
		return
	}

	// Get audio file
	file, header, err := r.FormFile("audio")
	if err != nil {
		log.Printf("[Upload] Audio file required: %v", err)
		http.Error(w, "Audio file required", http.StatusBadRequest)
		return
	}
	defer file.Close()
	log.Printf("[Upload] Received file: %s, size=%d", header.Filename, header.Size)

	// Generate recording ID
	entropy := rand.Reader
	recordingID, err := ulid.New(ulid.Timestamp(time.Now()), entropy)
	if err != nil {
		http.Error(w, "Failed to generate ID", http.StatusInternalServerError)
		return
	}

	// Create session directory - use absolute path based on data directory
	dataDir := filepath.Join("..", "data", "audio")
	if err := os.MkdirAll(dataDir, 0755); err != nil {
		log.Printf("[Upload] Failed to create data/audio directory: %v", err)
		http.Error(w, "Failed to create data directory", http.StatusInternalServerError)
		return
	}

	sessionDir := filepath.Join(dataDir, sessionID)
	log.Printf("[Upload] Creating session directory: %s", sessionDir)
	if err := os.MkdirAll(sessionDir, 0755); err != nil {
		log.Printf("[Upload] Failed to create session directory: %v", err)
		http.Error(w, "Failed to create session directory", http.StatusInternalServerError)
		return
	}

	// Save original file
	promptIDInt, _ := strconv.Atoi(promptID)
	originalFilename := fmt.Sprintf("%06d_%s_original.wav", promptIDInt, recordingID.String())
	originalPath := filepath.Join(sessionDir, originalFilename)
	log.Printf("[Upload] Saving original to: %s", originalPath)

	originalFile, err := os.Create(originalPath)
	if err != nil {
		log.Printf("[Upload] Failed to create file: %v", err)
		http.Error(w, "Failed to save file", http.StatusInternalServerError)
		return
	}

	written, err := io.Copy(originalFile, file)
	originalFile.Close()
	if err != nil {
		log.Printf("[Upload] Failed to write file: %v", err)
		http.Error(w, "Failed to write file", http.StatusInternalServerError)
		return
	}
	log.Printf("[Upload] Saved %d bytes", written)

	// Resample with ffmpeg
	finalFilename := fmt.Sprintf("%06d_%s.wav", promptIDInt, recordingID.String())
	finalPath := filepath.Join(sessionDir, finalFilename)
	log.Printf("[Upload] Resampling with ffmpeg: %s -> %s", originalPath, finalPath)

	cmd := exec.Command("ffmpeg", "-y", "-i", originalPath, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", finalPath)
	if output, err := cmd.CombinedOutput(); err != nil {
		log.Printf("[Upload] ffmpeg failed: %v, output: %s", err, string(output))
		os.Remove(originalPath)
		http.Error(w, "Failed to resample audio: "+err.Error(), http.StatusInternalServerError)
		return
	}
	log.Printf("[Upload] Resampling complete")

	// Analyze the resampled file
	validation := analyzeAudio(finalPath)

	// Determine status
	status := "active"
	if !validation.Accepted {
		status = "rejected"
	}

	// Insert into database
	relativePath := filepath.Join(sessionID, finalFilename)
	log.Printf("[Upload] Inserting into DB: recording_id=%s, duration=%.2f, status=%s",
		recordingID.String(), validation.Duration, status)
	_, err = db.DB.Exec(
		`INSERT INTO recordings (id, prompt_id, session_id, filename, duration_seconds, sample_rate, status, rejection_reason, rms_energy, peak_amplitude)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		recordingID.String(),
		promptIDInt,
		sessionID,
		relativePath,
		validation.Duration,
		16000,
		status,
		func() string {
			if len(validation.Issues) > 0 {
				return validation.Issues[0]
			}
			return ""
		}(),
		validation.RMSEnergy,
		validation.PeakAmplitude,
	)
	if err != nil {
		log.Printf("[Upload] Database insert failed: %v", err)
		os.Remove(originalPath)
		os.Remove(finalPath)
		http.Error(w, "Failed to save recording: "+err.Error(), http.StatusInternalServerError)
		return
	}
	log.Printf("[Upload] Successfully saved recording %s", recordingID.String())

	resp := RecordingResponse{
		RecordingID: recordingID.String(),
		Status:      status,
		Validation:  validation,
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

func analyzeAudio(path string) ValidationResult {
	// Read the WAV file
	data, err := os.ReadFile(path)
	if err != nil {
		return ValidationResult{Issues: []string{"read_error"}, Accepted: false}
	}

	// Parse WAV header (44 bytes)
	if len(data) < 44 {
		return ValidationResult{Issues: []string{"invalid_wav"}, Accepted: false}
	}

	// Extract format info
	numChannels := int(data[22]) + int(data[23])<<8
	sampleRate := int(data[24]) + int(data[25])<<8 + int(data[26])<<16 + int(data[27])<<24
	bitsPerSample := int(data[34]) + int(data[35])<<8

	// Calculate duration
	dataSize := len(data) - 44
	bytesPerSample := bitsPerSample / 8
	samples := dataSize / (bytesPerSample * numChannels)
	duration := float64(samples) / float64(sampleRate)

	// Analyze audio data
	var sumSquares float64
	var peak float64
	var clipCount int

	for i := 44; i < len(data)-1; i += 2 {
		sample := int16(data[i]) | int16(data[i+1])<<8
		normalized := float64(sample) / 32768.0

		sumSquares += normalized * normalized
		abs := math.Abs(normalized)
		if abs > peak {
			peak = abs
		}
		if abs > 0.99 {
			clipCount++
		}
	}

	totalSamples := (len(data) - 44) / 2
	rms := math.Sqrt(sumSquares / float64(totalSamples))
	clipRatio := float64(clipCount) / float64(totalSamples)

	// Validate
	var issues []string
	accepted := true

	if duration < MinDuration {
		issues = append(issues, "too_short")
		accepted = false
	}
	if duration > MaxDuration {
		issues = append(issues, "too_long")
		accepted = false
	}
	if rms < MinRMS {
		issues = append(issues, "silence")
		accepted = false
	}
	if clipRatio > ClippingThreshold {
		issues = append(issues, "clipping")
		accepted = false
	}

	return ValidationResult{
		Duration:      duration,
		RMSEnergy:     rms,
		PeakAmplitude: peak,
		Issues:        issues,
		Accepted:      accepted,
	}
}

func RedoRecording(w http.ResponseWriter, r *http.Request) {
	recordingID := chi.URLParam(r, "id")

	// Get the old recording details
	var promptID int
	var sessionID string
	err := db.DB.QueryRow(
		"SELECT prompt_id, session_id FROM recordings WHERE id = ?",
		recordingID,
	).Scan(&promptID, &sessionID)
	if err != nil {
		http.Error(w, "Recording not found", http.StatusNotFound)
		return
	}

	// Generate new recording ID
	entropy := rand.Reader
	newID, err := ulid.New(ulid.Timestamp(time.Now()), entropy)
	if err != nil {
		http.Error(w, "Failed to generate ID", http.StatusInternalServerError)
		return
	}

	// Mark old recording as superseded
	_, err = db.DB.Exec(
		"UPDATE recordings SET status = 'superseded', superseded_by = ? WHERE id = ?",
		newID.String(), recordingID,
	)
	if err != nil {
		http.Error(w, "Failed to mark recording superseded", http.StatusInternalServerError)
		return
	}

	// Return the prompt for re-recording
	var text string
	err = db.DB.QueryRow("SELECT text FROM prompts WHERE id = ?", promptID).Scan(&text)
	if err != nil {
		http.Error(w, "Prompt not found", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"new_recording_id": newID.String(),
		"prompt_id":        promptID,
		"text":             text,
		"session_id":       sessionID,
	})
}
