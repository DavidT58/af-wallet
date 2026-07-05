package config

import "testing"

func TestLoadExampleConfig(t *testing.T) {
	cfg, err := Load("../../config.example.yaml")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.Listen != ":8080" {
		t.Errorf("Listen = %q, want :8080", cfg.Listen)
	}
	for _, network := range []string{"mainnet", "testnet"} {
		for _, chain := range []string{"prime", "vector", "nexus", "base"} {
			if _, ok := cfg.Chain(network, chain); !ok {
				t.Errorf("missing chain %s/%s in example config", network, chain)
			}
		}
	}
	vector, _ := cfg.Chain("mainnet", "vector")
	if vector.Kind != KindCardano {
		t.Errorf("vector kind = %q, want cardano", vector.Kind)
	}
	base, _ := cfg.Chain("mainnet", "base")
	if base.Kind != KindEVM {
		t.Errorf("base kind = %q, want evm", base.Kind)
	}
}

func TestLoadRejectsUnknownKind(t *testing.T) {
	dir := t.TempDir()
	path := dir + "/bad.yaml"
	if err := writeFile(path, "networks:\n  x:\n    chains:\n      y:\n        kind: quantum\n"); err != nil {
		t.Fatal(err)
	}
	if _, err := Load(path); err == nil {
		t.Fatal("expected error for unknown chain kind")
	}
}
