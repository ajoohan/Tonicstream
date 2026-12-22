package main

import "testing"

func TestParseProxy(t *testing.T) {
	for in, want := range map[string]string{
		"proxy.corp:8080":      "http://proxy.corp:8080",
		"http=a:1;https=b:2":   "http://b:2",
		"http=a:1;ftp=c:3":     "http://a:1",
		"socks=127.0.0.1:1080": "socks5://127.0.0.1:1080",
		"socks=s:1;http=a:1":   "http://a:1",
		"https=http://b:2":     "http://b:2",
		"":                     "",
		"ftp=c:3":              "",
	} {
		got := ""
		if u := parseProxy(in); u != nil {
			got = u.String()
		}
		if got != want {
			t.Errorf("parseProxy(%q) = %q, want %q", in, got, want)
		}
	}
}
