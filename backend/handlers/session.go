package handlers

import (
	"crypto/rand"
	"encoding/json"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/oklog/ulid/v2"
	"voice-recorder/db"
)

type CreateSessionRequest struct {
	Name               string `json:"name"`
	MicDeviceName      string `json:"mic_device_name"`
	MicDeviceID        string `json:"mic_device_id"`
	DetectedSampleRate int    `json:"detected_sample_rate"`
	DetectedChannels   int    `json:"detected_channels"`
	UserAgent          string `json:"user_agent"`
	Notes              string `json:"notes"`
}

type SessionResponse struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	StartedAt time.Time `json:"started_at"`
}

func CreateSession(w http.ResponseWriter, r *http.Request) {
	var req CreateSessionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}

	// Generate ULID
	entropy := rand.Reader
	id, err := ulid.New(ulid.Timestamp(time.Now()), entropy)
	if err != nil {
		http.Error(w, "Failed to generate session ID", http.StatusInternalServerError)
		return
	}

	sessionID := id.String()

	// Use provided name or default to session ID
	name := req.Name
	if name == "" {
		name = sessionID
	}

	_, err = db.DB.Exec(
		`INSERT INTO sessions (id, name, mic_device_name, mic_device_id, detected_sample_rate, detected_channels, user_agent, notes)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		sessionID, name, req.MicDeviceName, req.MicDeviceID, req.DetectedSampleRate, req.DetectedChannels, req.UserAgent, req.Notes,
	)
	if err != nil {
		http.Error(w, "Failed to create session", http.StatusInternalServerError)
		return
	}

	resp := SessionResponse{
		ID:        sessionID,
		Name:      name,
		StartedAt: time.Now(),
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

func EndSession(w http.ResponseWriter, r *http.Request) {
	sessionID := chi.URLParam(r, "id")

	result, err := db.DB.Exec(
		"UPDATE sessions SET ended_at = CURRENT_TIMESTAMP WHERE id = ?",
		sessionID,
	)
	if err != nil {
		http.Error(w, "Failed to end session", http.StatusInternalServerError)
		return
	}

	rows, _ := result.RowsAffected()
	if rows == 0 {
		http.Error(w, "Session not found", http.StatusNotFound)
		return
	}

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "ended"})
}
