package main

import (
	"archive/zip"
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// 한 폴더를 바꿀 수 없어도 다른 폴더는 바꾸고, 모두 안 될 때만 오류로 끝난다
func TestRunKeepsGoing(t *testing.T) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for n, c := range map[string]string{"manifest.json": `{"name":"Tonicstream","version":"9.0"}`, "popup.js": "x"} {
		w, _ := zw.Create(n)
		w.Write([]byte(c))
	}
	zw.Close()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, ".json") {
			fmt.Fprint(w, `{"version":"9.0"}`)
			return
		}
		w.Write(buf.Bytes())
	}))
	defer srv.Close()
	t.Setenv("TONIC_SITE", srv.URL)
	setup := func(bad ...bool) (string, []string) {
		ud := t.TempDir()
		var dirs []string
		for i, b := range bad {
			d := t.TempDir()
			dirs = append(dirs, d)
			os.WriteFile(filepath.Join(d, "manifest.json"), []byte(`{"name":"Tonicstream","version":"1.0"}`), 0o644)
			if b { // 파일 자리에 폴더가 있어 바꿀 수 없는 상태
				os.MkdirAll(filepath.Join(d, "popup.js", "x"), 0o755)
			}
			p := filepath.Join(ud, fmt.Sprintf("Profile %d", i))
			os.MkdirAll(p, 0o755)
			os.WriteFile(filepath.Join(p, "Preferences"), []byte(fmt.Sprintf(`{"extensions":{"settings":{"a":{"path":%q}}}}`, d)), 0o644)
		}
		return ud, dirs
	}
	ud, dirs := setup(true, false)
	res, err := run([]string{ud}, t.TempDir())
	if err != nil || len(res.Failed) != 1 || len(res.Updated) != 1 || folderVersion(dirs[1]) != "9.0" || folderVersion(dirs[0]) != "1.0" {
		t.Fatalf("res=%+v err=%v", res, err)
	}
	ud, _ = setup(true)
	if _, err := run([]string{ud}, t.TempDir()); err == nil {
		t.Fatal("모두 실패했는데 오류가 없다")
	}
}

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
