import { useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams, useNavigate } from 'react-router-dom';
import { SessionList } from './components/SessionList';
import { Recorder } from './components/Recorder';

function HomePage() {
  const navigate = useNavigate();
  const isNavigating = useRef(false);

  const handleNewSession = () => {
    if (isNavigating.current) return;
    isNavigating.current = true;
    navigate('/session/new');
  };

  const handleResumeSession = (sessionId: string) => {
    if (isNavigating.current) return;
    isNavigating.current = true;
    navigate(`/session/${sessionId}`);
  };

  return (
    <SessionList
      onNewSession={handleNewSession}
      onResumeSession={handleResumeSession}
    />
  );
}

function NewSessionPage() {
  const navigate = useNavigate();

  const handleEndSession = () => {
    navigate('/');
  };

  return (
    <Recorder
      sessionId={null}
      mode="new"
      onEndSession={handleEndSession}
    />
  );
}

function SessionPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const handleEndSession = () => {
    navigate('/');
  };

  if (!id) {
    return <Navigate to="/" />;
  }

  return (
    <Recorder
      sessionId={id}
      mode="resume"
      onEndSession={handleEndSession}
    />
  );
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/session/new" element={<NewSessionPage />} />
        <Route path="/session/:id" element={<SessionPage />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
