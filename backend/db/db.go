package db

import (
	"fmt"
	"log"
	"os"
	"path/filepath"

	"database/sql"
	_ "modernc.org/sqlite"
)

var DB *sql.DB

func Init() error {
	dataDir := filepath.Join("..", "data")
	if err := os.MkdirAll(dataDir, 0755); err != nil {
		return fmt.Errorf("failed to create data directory: %w", err)
	}

	dbPath := filepath.Join(dataDir, "recorder.db")
	log.Printf("[DB] Opening database at %s", dbPath)

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return fmt.Errorf("failed to open database: %w", err)
	}

	if err := db.Ping(); err != nil {
		return fmt.Errorf("failed to ping database: %w", err)
	}

	log.Println("[DB] Database connection established")

	// Run migrations
	if err := RunMigrations(db); err != nil {
		return fmt.Errorf("failed to run migrations: %w", err)
	}

	// Seed prompts if empty
	if err := SeedPrompts(db); err != nil {
		return fmt.Errorf("failed to seed prompts: %w", err)
	}

	DB = db
	log.Println("[DB] Database initialization complete")
	return nil
}
