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

type IndexerKind string

const (
	IndexerBlockfrost IndexerKind = "blockfrost"
	IndexerKoios      IndexerKind = "koios"
)

type Config struct {
	Listen      string                   `yaml:"listen"`
	CORSOrigins []string                 `yaml:"cors_origins"`
	Prices      PricesConfig             `yaml:"prices"`
	Networks    map[string]NetworkConfig `yaml:"networks"`
}

type PricesConfig struct {
	CoinGeckoURL string `yaml:"coingecko_url"`
	ApexID       string `yaml:"apex_id"`
	EthID        string `yaml:"eth_id"`
	CacheSeconds int    `yaml:"cache_seconds"`
}

type NetworkConfig struct {
	SkylineURL string                 `yaml:"skyline_url"`
	Chains     map[string]ChainConfig `yaml:"chains"`
}

type ChainConfig struct {
	Kind      ChainKind `yaml:"kind"`
	OgmiosURL string    `yaml:"ogmios_url"`
	// IndexerKind selects the adapter for indexer_url; empty defaults to blockfrost.
	IndexerKind    IndexerKind `yaml:"indexer_kind"`
	IndexerURL     string      `yaml:"indexer_url"`
	SubmitURL      string      `yaml:"submit_url"`
	RPCURL         string      `yaml:"rpc_url"`
	ExplorerAPIURL string      `yaml:"explorer_api_url"`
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
	if cfg.Prices.CoinGeckoURL == "" {
		cfg.Prices.CoinGeckoURL = "https://api.coingecko.com"
	}
	if cfg.Prices.ApexID == "" {
		cfg.Prices.ApexID = "apex-4"
	}
	if cfg.Prices.EthID == "" {
		cfg.Prices.EthID = "ethereum"
	}
	if cfg.Prices.CacheSeconds == 0 {
		cfg.Prices.CacheSeconds = 60
	}
	for network, nc := range cfg.Networks {
		for chain, cc := range nc.Chains {
			if cc.Kind != KindCardano && cc.Kind != KindEVM {
				return nil, fmt.Errorf("chain %s/%s: unknown kind %q", network, chain, cc.Kind)
			}
			if cc.IndexerKind != "" && cc.IndexerKind != IndexerBlockfrost && cc.IndexerKind != IndexerKoios {
				return nil, fmt.Errorf("chain %s/%s: unknown indexer_kind %q", network, chain, cc.IndexerKind)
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
