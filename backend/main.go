package main

import (
	"log"
	"net/http"
	"os"
	"os/exec"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"voice-recorder/db"
	"voice-recorder/handlers"
)

func main() {
	// Check for ffmpeg
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		log.Println("WARNING: ffmpeg not found in PATH. Audio resampling will fail.")
		log.Println("Please install ffmpeg: https://ffmpeg.org/download.html")
	}

	// Initialize database
	if err := db.Init(); err != nil {
		log.Fatalf("Failed to initialize database: %v", err)
	}
	defer db.DB.Close()

	// Create router
	r := chi.NewRouter()

	// Middleware
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)

	// CORS
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{"http://localhost:5173"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-CSRF-Token"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	// API routes
	r.Route("/api", func(r chi.Router) {
		r.Post("/session", handlers.CreateSession)
		r.Post("/session/{id}/end", handlers.EndSession)
		r.Get("/sessions", handlers.ListSessions)
		r.Get("/session", handlers.GetSession)
		r.Delete("/session/{id}", handlers.DeleteSession)
		r.Get("/next-prompt", handlers.GetNextPrompt)
		r.Post("/recording", handlers.UploadRecording)
		r.Post("/recording/{id}/redo", handlers.RedoRecording)
		r.Post("/skip/{prompt_id}", handlers.SkipPrompt)
		r.Get("/stats", handlers.GetStats)
	})

	// Serve audio files from data/audio
	workDir, _ := os.Getwd()
	audioDir := http.Dir(workDir + "/../data/audio")
	r.Get("/data/audio/*", func(w http.ResponseWriter, r *http.Request) {
		pathPrefix := "/data/audio/"
		fs := http.StripPrefix(pathPrefix, http.FileServer(audioDir))
		fs.ServeHTTP(w, r)
	})

	// Static files (frontend build)
	filesDir := http.Dir(workDir + "/../frontend/dist")
	FileServer(r, "/", filesDir)

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	log.Printf("Server starting on http://localhost:%s", port)
	log.Fatal(http.ListenAndServe(":"+port, r))
}

// FileServer conveniently sets up a http.FileServer handler to serve
// static files from a http.FileSystem.
func FileServer(r chi.Router, path string, root http.FileSystem) {
	if path != "/" && path[len(path)-1] != '/' {
		r.Get(path, http.RedirectHandler(path+"/", http.StatusMovedPermanently).ServeHTTP)
		path += "/"
	}
	path += "*"

	r.Get(path, func(w http.ResponseWriter, r *http.Request) {
		rctx := chi.RouteContext(r.Context())
		pathPrefix := strings.TrimSuffix(rctx.RoutePattern(), "/*")
		fs := http.StripPrefix(pathPrefix, http.FileServer(root))
		fs.ServeHTTP(w, r)
	})
}
