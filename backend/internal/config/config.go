package config

import (
	"fmt"
	"os"

	"gopkg.in/yaml.v3"
)

type ChainKind string

const (
	KindCardano ChainKind = "cardano"
	KindEVM     ChainKind = "evm"
)

type Config struct {
	Listen      string                   `yaml:"listen"`
	CORSOrigins []string                 `yaml:"cors_origins"`
	Networks    map[string]NetworkConfig `yaml:"networks"`
}

type NetworkConfig struct {
	SkylineURL string                 `yaml:"skyline_url"`
	Chains     map[string]ChainConfig `yaml:"chains"`
}

type ChainConfig struct {
	Kind       ChainKind `yaml:"kind"`
	OgmiosURL  string    `yaml:"ogmios_url"`
	IndexerURL string    `yaml:"indexer_url"`
	SubmitURL  string    `yaml:"submit_url"`
	RPCURL     string    `yaml:"rpc_url"`
}

func Load(path string) (*Config, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config: %w", err)
	}
	var cfg Config
	if err := yaml.Unmarshal(raw, &cfg); err != nil {
		return nil, fmt.Errorf("parse config: %w", err)
	}
	if cfg.Listen == "" {
		cfg.Listen = ":8080"
	}
	for network, nc := range cfg.Networks {
		for chain, cc := range nc.Chains {
			if cc.Kind != KindCardano && cc.Kind != KindEVM {
				return nil, fmt.Errorf("chain %s/%s: unknown kind %q", network, chain, cc.Kind)
			}
		}
	}
	return &cfg, nil
}

// Chain returns the configuration for a network/chain pair, if present.
func (c *Config) Chain(network, chain string) (ChainConfig, bool) {
	nc, ok := c.Networks[network]
	if !ok {
		return ChainConfig{}, false
	}
	cc, ok := nc.Chains[chain]
	return cc, ok
}
