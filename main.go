package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"runtime"
	"strings"
	"syscall"
	"time"
)

const (
	appID        = "folio-photobook-studio"
	appName      = "Folio: Photobook Studio"
	defaultHost  = "127.0.0.1"
	defaultPort  = 41737
	healthPath   = "/__folio_health"
	shutdownWait = 5 * time.Second
)

// version is overridden at release build time via:
// -ldflags "-X main.version=v1.0.0"
var version = "dev"

//go:embed all:dist
var embeddedDist embed.FS

type healthResponse struct {
	App     string `json:"app"`
	Name    string `json:"name"`
	Version string `json:"version"`
}

func main() {
	portFlag := flag.Int("port", defaultPort, "Loopback port to serve on (keep default to preserve browser-stored projects)")
	noBrowser := flag.Bool("no-browser", false, "Do not automatically open the default web browser")
	allowFallback := flag.Bool("allow-fallback-port", false, "Use another free port if the requested port is occupied by a different app (note: browser storage is scoped per port)")
	showVersion := flag.Bool("version", false, "Print version information and exit")
	flag.Parse()

	if *showVersion {
		fmt.Printf("%s %s\n", appName, version)
		return
	}

	if *portFlag < 1 || *portFlag > 65535 {
		fmt.Fprintf(os.Stderr, "Invalid port %d. Please choose a port between 1 and 65535.\n", *portFlag)
		waitBeforeExit(*noBrowser)
		os.Exit(2)
	}

	distFS, err := fs.Sub(embeddedDist, "dist")
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to load embedded application files: %v\n", err)
		waitBeforeExit(*noBrowser)
		os.Exit(1)
	}

	// Ensure index.html is present inside the embedded build
	if _, err := fs.Stat(distFS, "index.html"); err != nil {
		fmt.Fprintf(os.Stderr, "Embedded build is missing index.html. Rebuild the web app with `npm run build` before compiling the Go binary.\n")
		waitBeforeExit(*noBrowser)
		os.Exit(1)
	}

	addr := fmt.Sprintf("%s:%d", defaultHost, *portFlag)
	url := fmt.Sprintf("http://%s", addr)

	listener, err := net.Listen("tcp", addr)
	if err != nil {
		if isAlreadyRunning(url) {
			fmt.Printf("%s is already running at %s\n", appName, url)
			if !*noBrowser {
				fmt.Println("Opening your existing session in the default browser...")
				if openErr := openBrowser(url); openErr != nil {
					fmt.Fprintf(os.Stderr, "Could not open browser automatically: %v\nPlease visit %s\n", openErr, url)
				}
			}
			return
		}

		if *allowFallback {
			fallbackListener, fbErr := net.Listen("tcp", defaultHost+":0")
			if fbErr != nil {
				fmt.Fprintf(os.Stderr, "Port %d is occupied by another application and no fallback port could be bound: %v\n", *portFlag, fbErr)
				waitBeforeExit(*noBrowser)
				os.Exit(1)
			}
			listener = fallbackListener
			addr = listener.Addr().String()
			url = fmt.Sprintf("http://%s", addr)
			fmt.Fprintf(os.Stderr, "Warning: port %d is in use by another app. Starting temporarily at %s\n", *portFlag, url)
			fmt.Fprintf(os.Stderr, "Note: projects stored in your browser under port %d won't appear on this temporary port.\n", *portFlag)
		} else {
			fmt.Fprintf(os.Stderr, "\nCould not start %s on %s.\n", appName, addr)
			fmt.Fprintf(os.Stderr, "Another program is already using port %d.\n\n", *portFlag)
			fmt.Fprintln(os.Stderr, "Close that program and run Folio again so your browser-stored albums remain accessible.")
			fmt.Fprintf(os.Stderr, "Or pass --port <number> (e.g. --port %d) to start on a separate port.\n\n", *portFlag+1)
			waitBeforeExit(*noBrowser)
			os.Exit(1)
		}
	}

	handler := newHandler(distFS, version)
	server := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	serveErr := make(chan error, 1)
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			serveErr <- err
		}
		close(serveErr)
	}()

	fmt.Printf("\n  %s (%s)\n", appName, version)
	fmt.Printf("  Serving locally at: %s\n", url)
	fmt.Println("  Local loopback only — your photos never leave your device.")
	fmt.Println("  Press Ctrl+C to stop.")
	fmt.Println()

	if !*noBrowser {
		// Brief yield so the listener is immediately accepting before browser opens
		time.Sleep(150 * time.Millisecond)
		if err := openBrowser(url); err != nil {
			fmt.Fprintf(os.Stderr, "Could not open browser automatically: %v\nOpen this URL manually: %s\n", err, url)
		}
	}

	select {
	case err := <-serveErr:
		if err != nil {
			fmt.Fprintf(os.Stderr, "Server error: %v\n", err)
			waitBeforeExit(*noBrowser)
			os.Exit(1)
		}
	case <-ctx.Done():
		fmt.Println("\nShutting down gracefully...")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownWait)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			fmt.Fprintf(os.Stderr, "Forced shutdown after timeout: %v\n", err)
			_ = server.Close()
		}
		fmt.Println("Stopped.")
	}
}

func newHandler(distFS fs.FS, appVersion string) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc(healthPath, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(healthResponse{
			App:     appID,
			Name:    appName,
			Version: appVersion,
		})
	})

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}

		// Clean and normalize URL path to prevent traversal
		cleanPath := path.Clean("/" + r.URL.Path)
		relPath := strings.TrimPrefix(cleanPath, "/")

		// Block private directories if any ever slipped into dist
		if strings.HasPrefix(relPath, "assets/private/") || relPath == "assets/private" {
			http.NotFound(w, r)
			return
		}

		if relPath == "" {
			relPath = "index.html"
		}

		info, err := fs.Stat(distFS, relPath)
		if err == nil && info.IsDir() {
			relPath = path.Join(relPath, "index.html")
			info, err = fs.Stat(distFS, relPath)
		}

		if err != nil {
			// Return real 404 for missing static assets instead of HTML
			if strings.HasPrefix(relPath, "assets/") || strings.HasPrefix(relPath, "src/") || path.Ext(relPath) != "" {
				http.NotFound(w, r)
				return
			}
			relPath = "index.html"
		}

		serveEmbeddedFile(w, r, distFS, relPath)
	})

	return withSecurityHeaders(mux)
}

func serveEmbeddedFile(w http.ResponseWriter, r *http.Request, distFS fs.FS, relPath string) {
	f, err := distFS.Open(relPath)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()

	// Guarantee consistent MIME types across all OSes (notably Windows registry quirks for .js/.mjs)
	contentType := detectContentType(relPath)
	if contentType != "" {
		w.Header().Set("Content-Type", contentType)
	}

	if relPath == "index.html" {
		w.Header().Set("Cache-Control", "no-cache")
	} else if strings.HasPrefix(relPath, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "public, max-age=3600")
	}

	if rs, ok := f.(io.ReadSeeker); ok {
		stat, err := f.Stat()
		var modTime time.Time
		if err == nil {
			modTime = stat.ModTime()
		}
		http.ServeContent(w, r, path.Base(relPath), modTime, rs)
		return
	}

	data, err := io.ReadAll(f)
	if err != nil {
		http.Error(w, "Failed to read file", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		_, _ = w.Write(data)
	}
}

func detectContentType(relPath string) string {
	switch strings.ToLower(path.Ext(relPath)) {
	case ".html", ".htm":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".ico":
		return "image/x-icon"
	case ".wasm":
		return "application/wasm"
	case ".woff":
		return "font/woff"
	case ".woff2":
		return "font/woff2"
	case ".ttf":
		return "font/ttf"
	case ".otf":
		return "font/otf"
	default:
		return mime.TypeByExtension(path.Ext(relPath))
	}
}

func withSecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

func isAlreadyRunning(baseURL string) bool {
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	resp, err := client.Get(baseURL + healthPath)
	if err != nil {
		return false
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return false
	}

	var hr healthResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&hr); err != nil {
		return false
	}
	return hr.App == appID
}

func openBrowser(targetURL string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", targetURL)
	case "darwin":
		cmd = exec.Command("open", targetURL)
	default:
		cmd = exec.Command("xdg-open", targetURL)
	}
	return cmd.Start()
}

func waitBeforeExit(headless bool) {
	if headless || runtime.GOOS != "windows" {
		return
	}
	fmt.Print("Press Enter to exit...")
	var buf [1]byte
	_, _ = os.Stdin.Read(buf[:])
}
