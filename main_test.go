package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func testFS() fstest.MapFS {
	return fstest.MapFS{
		"index.html":                  {Data: []byte("<!doctype html><title>Folio</title>")},
		"assets/app.js":               {Data: []byte("console.log('ok');")},
		"assets/style.css":            {Data: []byte("body{margin:0}")},
		"assets/private/secret.png": {Data: []byte("should-never-be-served")},
	}
}

func TestHealthEndpoint(t *testing.T) {
	h := newHandler(testFS(), "v1.2.3")
	req := httptest.NewRequest(http.MethodGet, healthPath, nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var hr healthResponse
	if err := json.NewDecoder(rec.Body).Decode(&hr); err != nil {
		t.Fatalf("failed to decode health json: %v", err)
	}
	if hr.App != appID {
		t.Fatalf("expected app %q, got %q", appID, hr.App)
	}
	if hr.Version != "v1.2.3" {
		t.Fatalf("expected version v1.2.3, got %q", hr.Version)
	}
}

func TestServeAssetsAndHeaders(t *testing.T) {
	h := newHandler(testFS(), "dev")

	// Root serves index.html with no-cache
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET / expected 200, got %d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("GET / expected no-cache, got %q", got)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("expected nosniff header, got %q", got)
	}

	// JS asset has ES-module-safe MIME type and immutable caching
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/assets/app.js", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /assets/app.js expected 200, got %d", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "javascript") {
		t.Fatalf("expected javascript content-type, got %q", ct)
	}
	if cc := rec.Header().Get("Cache-Control"); !strings.Contains(cc, "immutable") {
		t.Fatalf("expected immutable cache-control, got %q", cc)
	}

	// Missing asset returns 404 (not index.html)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/assets/missing.js", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing asset expected 404, got %d", rec.Code)
	}

	// Excluded private directory always returns 404
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/assets/private/secret.png", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("private asset expected 404, got %d", rec.Code)
	}

	// Client-side route falls back to index.html
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/album/editor", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("SPA route expected 200, got %d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "Folio") {
		t.Fatalf("SPA route did not return index.html")
	}
}

func TestMethodNotAllowed(t *testing.T) {
	h := newHandler(testFS(), "dev")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST / expected 405, got %d", rec.Code)
	}
}
