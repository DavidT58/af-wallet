package upstream

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"
)

type PriceQuote struct {
	USD float64 `json:"usd"`
}

type Prices struct {
	Apex PriceQuote `json:"apex"`
	Eth  PriceQuote `json:"eth"`
}

// CoinGecko fetches spot prices with a small in-memory cache. On upstream
// failure a warm cache is served stale rather than erroring.
type CoinGecko struct {
	URL           string
	ApexID, EthID string
	TTL           time.Duration
	Client        *http.Client

	mu      sync.Mutex
	cached  Prices
	warm    bool
	fetched time.Time
}

func (c *CoinGecko) Prices() (Prices, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.warm && time.Since(c.fetched) < c.TTL {
		return c.cached, nil
	}
	p, err := c.fetch()
	if err != nil {
		if c.warm {
			return c.cached, nil // serve stale
		}
		return Prices{}, err
	}
	c.cached, c.warm, c.fetched = p, true, time.Now()
	return p, nil
}

func (c *CoinGecko) fetch() (Prices, error) {
	u := fmt.Sprintf("%s/api/v3/simple/price?ids=%s,%s&vs_currencies=usd", c.URL, c.ApexID, c.EthID)
	resp, err := c.Client.Get(u)
	if err != nil {
		return Prices{}, fmt.Errorf("coingecko: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return Prices{}, fmt.Errorf("coingecko: status %d", resp.StatusCode)
	}
	var out map[string]PriceQuote
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&out); err != nil {
		return Prices{}, fmt.Errorf("coingecko: %w", err)
	}
	return Prices{Apex: out[c.ApexID], Eth: out[c.EthID]}, nil
}
