package handlers

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"voice-recorder/db"
)

type SkipRequest struct {
	Reason string `json:"reason"`
}

func SkipPrompt(w http.ResponseWriter, r *http.Request) {
	promptIDStr := chi.URLParam(r, "prompt_id")
	promptID, err := strconv.Atoi(promptIDStr)
	if err != nil {
		http.Error(w, "Invalid prompt_id", http.StatusBadRequest)
		return
	}

	sessionID := r.URL.Query().Get("session_id")
	if sessionID == "" {
		http.Error(w, "session_id required", http.StatusBadRequest)
		return
	}

	var req SkipRequest
	json.NewDecoder(r.Body).Decode(&req)

	_, err = db.DB.Exec(
		"INSERT INTO skips (prompt_id, session_id, reason) VALUES (?, ?, ?)",
		promptID, sessionID, req.Reason,
	)
	if err != nil {
		http.Error(w, "Failed to log skip", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "skipped"})
}
