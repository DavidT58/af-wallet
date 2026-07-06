package upstream

import (
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

// Etherscan queries an etherscan/Blockscout-v1 style ?module=&action= API.
type Etherscan struct {
	URL    string
	Client *http.Client
}

func (e *Etherscan) AddressTxs(addr string, page, count int) ([]TxSummary, error) {
	u := fmt.Sprintf("%s?module=account&action=txlist&address=%s&page=%d&offset=%d&sort=desc",
		e.URL, url.QueryEscape(addr), page, count)
	resp, err := e.Client.Get(u)
	if err != nil {
		return nil, fmt.Errorf("explorer: %w", err)
	}
	defer resp.Body.Close()
	var envelope struct {
		Status  string          `json:"status"`
		Message string          `json:"message"`
		Result  json.RawMessage `json:"result"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&envelope); err != nil {
		return nil, fmt.Errorf("explorer: %w", err)
	}
	var items []struct {
		BlockNumber string `json:"blockNumber"`
		TimeStamp   string `json:"timeStamp"`
		Hash        string `json:"hash"`
		From        string `json:"from"`
		To          string `json:"to"`
		Value       string `json:"value"`
		GasPrice    string `json:"gasPrice"`
		GasUsed     string `json:"gasUsed"`
	}
	if err := json.Unmarshal(envelope.Result, &items); err != nil {
		// On errors result is a message string (rate limit, bad address, ...).
		// "No transactions found" comes back as status 0 with an empty array,
		// which unmarshals fine above.
		return nil, fmt.Errorf("explorer: %s: %s", envelope.Message, strings.Trim(string(envelope.Result), `"`))
	}
	txs := make([]TxSummary, 0, len(items))
	for _, it := range items {
		value, err := parseAmount(it.Value)
		if err != nil {
			return nil, err
		}
		tx := TxSummary{
			Hash:    it.Hash,
			Inputs:  []TxIO{{Address: it.From, Native: value}},
			Outputs: []TxIO{{Address: it.To, Native: value}},
		}
		tx.Height, _ = strconv.ParseUint(it.BlockNumber, 10, 64)
		tx.Timestamp, _ = strconv.ParseInt(it.TimeStamp, 10, 64)
		if gasUsed, ok := new(big.Int).SetString(it.GasUsed, 10); ok {
			if gasPrice, ok := new(big.Int).SetString(it.GasPrice, 10); ok {
				tx.Fee = gasUsed.Mul(gasUsed, gasPrice).String()
			}
		}
		txs = append(txs, tx)
	}
	return txs, nil
}
