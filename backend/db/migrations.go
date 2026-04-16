package db

import (
	"database/sql"
	"fmt"
	"log"
	"sort"
	"strings"
)

// Migration represents a database schema migration
type Migration struct {
	Version int
	Name    string
	SQL     string
}

// migrations is an ordered list of all schema changes
var migrations = []Migration{
	{
		Version: 1,
		Name:    "initial_schema",
		SQL: `CREATE TABLE IF NOT EXISTS prompts (
  id INTEGER PRIMARY KEY,
  text TEXT NOT NULL,
  source TEXT,
  category TEXT,
  word_count INTEGER,
  added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  retired_at TIMESTAMP,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP,
  mic_device_name TEXT,
  mic_device_id TEXT,
  detected_sample_rate INTEGER,
  detected_channels INTEGER,
  user_agent TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY,
  prompt_id INTEGER NOT NULL REFERENCES prompts(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  filename TEXT NOT NULL,
  duration_seconds REAL NOT NULL,
  sample_rate INTEGER NOT NULL,
  status TEXT NOT NULL,
  rejection_reason TEXT,
  rms_energy REAL,
  peak_amplitude REAL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  superseded_by TEXT REFERENCES recordings(id)
);

CREATE TABLE IF NOT EXISTS skips (
  id INTEGER PRIMARY KEY,
  prompt_id INTEGER NOT NULL REFERENCES prompts(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_recordings_prompt ON recordings(prompt_id);
CREATE INDEX IF NOT EXISTS idx_recordings_session ON recordings(session_id);
CREATE INDEX IF NOT EXISTS idx_recordings_status ON recordings(status);
`,
	},
	{
		Version: 2,
		Name:    "add_session_name",
		SQL: `ALTER TABLE sessions ADD COLUMN name TEXT;

-- Set default name to id for existing sessions
UPDATE sessions SET name = id WHERE name IS NULL;
`,
	},
}

// RunMigrations executes all pending migrations
func RunMigrations(db *sql.DB) error {
	log.Println("[DB] Checking migration status...")

	// Create migrations tracking table
	_, err := db.Exec(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		)
	`)
	if err != nil {
		return fmt.Errorf("failed to create migrations table: %w", err)
	}

	// Get current version
	var currentVersion int
	err = db.QueryRow("SELECT COALESCE(MAX(version), 0) FROM schema_migrations").Scan(&currentVersion)
	if err != nil {
		return fmt.Errorf("failed to get current version: %w", err)
	}

	log.Printf("[DB] Current schema version: %d", currentVersion)

	// Sort migrations by version
	sort.Slice(migrations, func(i, j int) bool {
		return migrations[i].Version < migrations[j].Version
	})

	// Apply pending migrations
	for _, migration := range migrations {
		if migration.Version > currentVersion {
			log.Printf("[DB] Applying migration %d: %s", migration.Version, migration.Name)

			// Execute migration in a transaction
			tx, err := db.Begin()
			if err != nil {
				return fmt.Errorf("failed to begin transaction for migration %d: %w", migration.Version, err)
			}

			// Split SQL by semicolons and execute each statement
			statements := splitStatements(migration.SQL)
			for _, stmt := range statements {
				stmt = strings.TrimSpace(stmt)
				if stmt == "" {
					continue
				}
				if _, err := tx.Exec(stmt); err != nil {
					tx.Rollback()
					return fmt.Errorf("migration %d failed: %w", migration.Version, err)
				}
			}

			// Record migration
			_, err = tx.Exec("INSERT INTO schema_migrations (version, name) VALUES (?, ?)",
				migration.Version, migration.Name)
			if err != nil {
				tx.Rollback()
				return fmt.Errorf("failed to record migration %d: %w", migration.Version, err)
			}

			if err := tx.Commit(); err != nil {
				return fmt.Errorf("failed to commit migration %d: %w", migration.Version, err)
			}

			log.Printf("[DB] Migration %d applied successfully", migration.Version)
		}
	}

	log.Println("[DB] All migrations up to date")
	return nil
}

// splitStatements splits SQL by semicolons, handling multi-line statements
func splitStatements(sql string) []string {
	var statements []string
	var current strings.Builder
	inString := false
	stringChar := rune(0)

	for i, ch := range sql {
		if !inString && (ch == '\'' || ch == '"') {
			inString = true
			stringChar = ch
		} else if inString && ch == stringChar {
			// Check for escaped quotes
			if i > 0 {
				// Simple check - in real code, need to handle \'
				inString = false
				stringChar = 0
			}
		} else if ch == ';' && !inString {
			statements = append(statements, current.String())
			current.Reset()
			continue
		}
		current.WriteRune(ch)
	}

	// Add final statement
	if current.Len() > 0 {
		statements = append(statements, current.String())
	}

	return statements
}

// SeedPrompts inserts default prompts if none exist
func SeedPrompts(db *sql.DB) error {
	var count int
	if err := db.QueryRow("SELECT COUNT(*) FROM prompts").Scan(&count); err != nil {
		return fmt.Errorf("failed to count prompts: %w", err)
	}

	if count == 0 {
		log.Println("[DB] Seeding default prompts...")
		seedSQL := `INSERT INTO prompts (text, source, category, word_count) VALUES
('The quick brown fox jumps over the lazy dog.', 'generic', 'general', 9),
('Please call Stella. Ask her to bring these things with her from the store.', 'generic', 'general', 13),
('How much wood would a woodchuck chuck if a woodchuck could chuck wood?', 'generic', 'general', 14),
('She sells seashells by the seashore.', 'generic', 'general', 6),
('In 2024, the company reported record earnings of 3.5 billion dollars.', 'generic', 'technical', 11),
('The meeting is scheduled for 2:30 PM in conference room B.', 'generic', 'technical', 10),
('Temperatures will drop to minus five degrees overnight.', 'generic', 'technical', 8),
('Please confirm your appointment by replying yes or no.', 'generic', 'general', 9);`

		if _, err := db.Exec(seedSQL); err != nil {
			return fmt.Errorf("failed to seed prompts: %w", err)
		}
		log.Println("[DB] Default prompts seeded")
	}
	return nil
}
