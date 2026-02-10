#!/usr/bin/env python3
"""
Simple HTTP server with proper Range request support for video seeking.
"""
import http.server
import socketserver
import os
from pathlib import Path

class RangeRequestHandler(http.server.SimpleHTTPRequestHandler):
    """HTTP request handler with support for Range requests."""
    
    def end_headers(self):
        """Override to add CORS and Accept-Ranges headers."""
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()
    
    def do_GET(self):
        """Handle GET requests with Range support."""
        # Get the file path
        path = self.translate_path(self.path.split('?')[0])
        
        if not os.path.exists(path) or not os.path.isfile(path):
            return super().do_GET()
        
        # Get file size
        file_size = os.path.getsize(path)
        
        # Check for Range header
        range_header = self.headers.get('Range')
        
        if range_header:
            # Parse range header (e.g., "bytes=0-1000")
            try:
                range_match = range_header.replace('bytes=', '').split('-')
                start = int(range_match[0]) if range_match[0] else 0
                end = int(range_match[1]) if range_match[1] else file_size - 1
                
                # Validate range
                if start >= file_size or end >= file_size or start > end:
                    self.send_error(416, "Requested Range Not Satisfiable")
                    return
                
                # Send 206 Partial Content response
                self.send_response(206)
                self.send_header('Content-Type', self.guess_type(path))
                self.send_header('Content-Range', f'bytes {start}-{end}/{file_size}')
                self.send_header('Content-Length', str(end - start + 1))
                self.send_header('Accept-Ranges', 'bytes')
                self.send_header('Cache-Control', 'no-cache')
                self.end_headers()
                
                # Send file content
                with open(path, 'rb') as f:
                    f.seek(start)
                    chunk_size = 64 * 1024  # 64KB chunks
                    bytes_to_send = end - start + 1
                    
                    while bytes_to_send > 0:
                        chunk = f.read(min(chunk_size, bytes_to_send))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        bytes_to_send -= len(chunk)
            except Exception as e:
                print(f"Error handling range request: {e}")
                self.send_error(500, "Internal Server Error")
        else:
            # No range header, send entire file
            self.send_response(200)
            self.send_header('Content-Type', self.guess_type(path))
            self.send_header('Content-Length', str(file_size))
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Cache-Control', 'no-cache')
            self.end_headers()
            
            with open(path, 'rb') as f:
                self.copyfile(f, self.wfile)

def run_server(port=8000):
    """Run the HTTP server."""
    os.chdir(Path(__file__).parent)
    
    with socketserver.TCPServer(("", port), RangeRequestHandler) as httpd:
        print(f"Server running at http://localhost:{port}/")
        print("Press Ctrl+C to stop")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer stopped")

if __name__ == '__main__':
    run_server()

