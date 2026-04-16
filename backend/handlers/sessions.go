package handlers

import (
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/go-chi/chi/v5"
	"voice-recorder/db"
)

type SessionListItem struct {
	ID                   string     `json:"id"`
	Name                 string     `json:"name"`
	StartedAt            time.Time  `json:"started_at"`
	EndedAt              *time.Time `json:"ended_at"`
	MicDeviceName        string     `json:"mic_device_name"`
	RecordedCount        int        `json:"recorded_count"`
	SkippedCount         int        `json:"skipped_count"`
	RemainingCount       int        `json:"remaining_count"`
	TotalDurationSeconds float64    `json:"total_duration_seconds"`
	IsEnded              bool       `json:"is_ended"`
	LastActivityAt       string     `json:"last_activity_at"` // SQLite returns as string
}

func ListSessions(w http.ResponseWriter, r *http.Request) {
	log.Println("[API] GET /api/sessions - Listing all sessions")

	// Simplified query to avoid complex nested subqueries
	// Order by last recording/skip time, then by session start time
	rows, err := db.DB.Query(`
		SELECT
			s.id,
			s.name,
			s.started_at,
			s.ended_at,
			s.mic_device_name,
			COALESCE(r.recorded_count, 0) as recorded_count,
			COALESCE(r.total_duration, 0) as total_duration,
			COALESCE(sk.skipped_count, 0) as skipped_count,
			COALESCE(r.last_recording, sk.last_skip, s.started_at) as last_activity
		FROM sessions s
		LEFT JOIN (
			SELECT
				session_id,
				COUNT(*) as recorded_count,
				SUM(duration_seconds) as total_duration,
				MAX(created_at) as last_recording
			FROM recordings
			WHERE status = 'active'
			GROUP BY session_id
		) r ON s.id = r.session_id
		LEFT JOIN (
			SELECT
				session_id,
				COUNT(*) as skipped_count,
				MAX(created_at) as last_skip
			FROM skips
			GROUP BY session_id
		) sk ON s.id = sk.session_id
		ORDER BY last_activity DESC
	`)
	if err != nil {
		log.Printf("[API] Database error listing sessions: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	sessions := make([]SessionListItem, 0)
	for rows.Next() {
		var s SessionListItem
		var endedAt sql.NullTime

		err := rows.Scan(
			&s.ID,
			&s.Name,
			&s.StartedAt,
			&endedAt,
			&s.MicDeviceName,
			&s.RecordedCount,
			&s.TotalDurationSeconds,
			&s.SkippedCount,
			&s.LastActivityAt,
		)
		if err != nil {
			log.Printf("[API] Scan error: %v", err)
			continue
		}

		if endedAt.Valid {
			s.EndedAt = &endedAt.Time
			s.IsEnded = true
		}

		// Calculate remaining prompts
		var totalPrompts int
		err = db.DB.QueryRow("SELECT COUNT(*) FROM prompts WHERE retired_at IS NULL").Scan(&totalPrompts)
		if err == nil {
			s.RemainingCount = totalPrompts - s.RecordedCount - s.SkippedCount
			if s.RemainingCount < 0 {
				s.RemainingCount = 0
			}
		}

		sessions = append(sessions, s)
	}

	if err := rows.Err(); err != nil {
		log.Printf("[API] Row iteration error: %v", err)
	}

	log.Printf("[API] Returning %d sessions", len(sessions))

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(sessions)
}

func GetSession(w http.ResponseWriter, r *http.Request) {
	sessionID := r.URL.Query().Get("id")
	if sessionID == "" {
		http.Error(w, "id required", http.StatusBadRequest)
		return
	}

	var s SessionListItem
	var endedAt sql.NullTime

	err := db.DB.QueryRow(`
		SELECT
			s.id,
			s.name,
			s.started_at,
			s.ended_at,
			s.mic_device_name,
			COALESCE(r.recorded_count, 0) as recorded_count,
			COALESCE(sk.skipped_count, 0) as skipped_count,
			COALESCE(r.total_duration, 0) as total_duration,
			COALESCE(la.last_activity, s.started_at) as last_activity
		FROM sessions s
		LEFT JOIN (
			SELECT
				session_id,
				COUNT(*) as recorded_count,
				SUM(duration_seconds) as total_duration
			FROM recordings
			WHERE status = 'active'
			GROUP BY session_id
		) r ON s.id = r.session_id
		LEFT JOIN (
			SELECT
				session_id,
				COUNT(*) as skipped_count
			FROM skips
			GROUP BY session_id
		) sk ON s.id = sk.session_id
		LEFT JOIN (
			SELECT
				session_id,
				MAX(created_at) as last_activity
			FROM (
				SELECT session_id, created_at FROM recordings
				UNION ALL
				SELECT session_id, created_at FROM skips
			)
			GROUP BY session_id
		) la ON s.id = la.session_id
		WHERE s.id = ?
	`, sessionID).Scan(
		&s.ID,
		&s.Name,
		&s.StartedAt,
		&endedAt,
		&s.MicDeviceName,
		&s.RecordedCount,
		&s.SkippedCount,
		&s.TotalDurationSeconds,
		&s.LastActivityAt,
	)

	if err == sql.ErrNoRows {
		http.Error(w, "Session not found", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	if endedAt.Valid {
		s.EndedAt = &endedAt.Time
		s.IsEnded = true
	}

	// Calculate remaining
	var totalPrompts int
	err = db.DB.QueryRow("SELECT COUNT(*) FROM prompts WHERE retired_at IS NULL").Scan(&totalPrompts)
	if err == nil {
		s.RemainingCount = totalPrompts - s.RecordedCount - s.SkippedCount
		if s.RemainingCount < 0 {
			s.RemainingCount = 0
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(s)
}

// DeleteSession permanently deletes a session and all its data
func DeleteSession(w http.ResponseWriter, r *http.Request) {
	sessionID := chi.URLParam(r, "id")
	log.Printf("[API] DELETE /api/session/%s - Hard deleting session", sessionID)

	// Start transaction
	tx, err := db.DB.Begin()
	if err != nil {
		log.Printf("[API] Failed to begin transaction: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback()

	// Get list of audio files to delete
	rows, err := tx.Query("SELECT filename FROM recordings WHERE session_id = ?", sessionID)
	if err != nil {
		log.Printf("[API] Failed to query recordings: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	var filesToDelete []string
	for rows.Next() {
		var filename string
		if err := rows.Scan(&filename); err == nil {
			filesToDelete = append(filesToDelete, filename)
		}
	}
	rows.Close()

	// Delete from recordings (skips will cascade if we had FK constraints, but we don't)
	_, err = tx.Exec("DELETE FROM recordings WHERE session_id = ?", sessionID)
	if err != nil {
		log.Printf("[API] Failed to delete recordings: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	// Delete from skips
	_, err = tx.Exec("DELETE FROM skips WHERE session_id = ?", sessionID)
	if err != nil {
		log.Printf("[API] Failed to delete skips: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	// Delete the session itself
	result, err := tx.Exec("DELETE FROM sessions WHERE id = ?", sessionID)
	if err != nil {
		log.Printf("[API] Failed to delete session: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	rowsAffected, _ := result.RowsAffected()
	if rowsAffected == 0 {
		http.Error(w, "Session not found", http.StatusNotFound)
		return
	}

	// Commit transaction
	if err := tx.Commit(); err != nil {
		log.Printf("[API] Failed to commit transaction: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	// Delete audio files from disk (outside transaction since it's not atomic)
	audioDir := filepath.Join("..", "data", "audio", sessionID)
	if err := os.RemoveAll(audioDir); err != nil {
		// Log error but don't fail the request since DB is already cleaned
		log.Printf("[API] Warning: Failed to delete audio directory %s: %v", audioDir, err)
	} else {
		log.Printf("[API] Deleted audio directory: %s", audioDir)
	}

	// Also delete individual files that might be outside the session dir
	for _, filename := range filesToDelete {
		filePath := filepath.Join("..", "data", "audio", filename)
		if err := os.Remove(filePath); err != nil {
			// File might already be deleted or not exist, just log
			log.Printf("[API] Note: Could not delete file %s: %v", filePath, err)
		}
	}

	log.Printf("[API] Session %s deleted successfully (%d files removed)", sessionID, len(filesToDelete))
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"deleted":      true,
		"sessionId":    sessionID,
		"filesRemoved": len(filesToDelete),
	})
}
