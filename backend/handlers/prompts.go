package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http"

	"voice-recorder/db"
)

type PromptResponse struct {
	ID        int    `json:"id"`
	Text      string `json:"text"`
	SessionID string `json:"session_id"`
}

func GetNextPrompt(w http.ResponseWriter, r *http.Request) {
	sessionID := r.URL.Query().Get("session_id")
	if sessionID == "" {
		http.Error(w, "session_id required", http.StatusBadRequest)
		return
	}

	// Find next prompt that:
	// 1. Is not retired
	// 2. Has no active recording for this session
	// 3. Has not been skipped in this session
	var prompt PromptResponse
	err := db.DB.QueryRow(`
		SELECT p.id, p.text
		FROM prompts p
		WHERE p.retired_at IS NULL
		  AND p.id NOT IN (
			SELECT prompt_id FROM recordings
			WHERE session_id = ? AND status = 'active'
		  )
		  AND p.id NOT IN (
			SELECT prompt_id FROM skips WHERE session_id = ?
		  )
		ORDER BY p.id
		LIMIT 1
	`, sessionID, sessionID).Scan(&prompt.ID, &prompt.Text)

	if err == sql.ErrNoRows {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"id":   nil,
			"text": "No more prompts available",
		})
		return
	}
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	prompt.SessionID = sessionID
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(prompt)
}
