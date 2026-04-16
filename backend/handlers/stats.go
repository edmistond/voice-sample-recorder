package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http"

	"voice-recorder/db"
)

type StatsResponse struct {
	RecordedCount             int     `json:"recorded_count"`
	SkippedCount              int     `json:"skipped_count"`
	TotalDurationSeconds      float64 `json:"total_duration_seconds"`
	PromptsRemainingInSession int     `json:"prompts_remaining_in_session"`
}

func GetStats(w http.ResponseWriter, r *http.Request) {
	sessionID := r.URL.Query().Get("session_id")
	if sessionID == "" {
		http.Error(w, "session_id required", http.StatusBadRequest)
		return
	}

	var stats StatsResponse

	// Count active recordings
	err := db.DB.QueryRow(
		"SELECT COUNT(*), COALESCE(SUM(duration_seconds), 0) FROM recordings WHERE session_id = ? AND status = 'active'",
		sessionID,
	).Scan(&stats.RecordedCount, &stats.TotalDurationSeconds)
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	// Count skips
	err = db.DB.QueryRow(
		"SELECT COUNT(*) FROM skips WHERE session_id = ?",
		sessionID,
	).Scan(&stats.SkippedCount)
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	// Count remaining prompts
	var remaining int
	err = db.DB.QueryRow(`
		SELECT COUNT(*) FROM prompts
		WHERE retired_at IS NULL
		  AND id NOT IN (
			SELECT prompt_id FROM recordings WHERE session_id = ? AND status = 'active'
		  )
		  AND id NOT IN (
			SELECT prompt_id FROM skips WHERE session_id = ?
		  )
	`, sessionID, sessionID).Scan(&remaining)
	if err != nil && err != sql.ErrNoRows {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	stats.PromptsRemainingInSession = remaining

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(stats)
}
