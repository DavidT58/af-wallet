package main

import (
	"flag"
	"log"
	"net/http"
	"time"

	"github.com/DavidT58/apex-fusion-wallet/backend/internal/config"
	"github.com/DavidT58/apex-fusion-wallet/backend/internal/server"
)

func main() {
	configPath := flag.String("config", "config.yaml", "path to configuration file")
	flag.Parse()

	cfg, err := config.Load(*configPath)
	if err != nil {
		log.Fatalf("walletd: %v", err)
	}

	srv := &http.Server{
		Addr:              cfg.Listen,
		Handler:           server.New(cfg).Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Printf("walletd %s listening on %s", server.Version, cfg.Listen)
	if err := srv.ListenAndServe(); err != nil {
		log.Fatalf("walletd: %v", err)
	}
}
