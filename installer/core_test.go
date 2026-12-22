package main

import (
	"archive/zip"
	"bytes"
	"errors"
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
	for _, f := range [][2]string{{"a.js", "new"}, {"manifest.json", `{"name":"Tonicstream","version":"9.0"}`}, {"popup.js", "new"}} {
		w, _ := zw.Create(f[0])
		w.Write([]byte(f[1]))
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
			os.WriteFile(filepath.Join(d, "a.js"), []byte("old"), 0o644)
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
	// 실패한 폴더는 옛 파일 그대로, 성공한 폴더는 모두 새 파일이고 임시 파일이 남지 않는다
	for i, want := range []string{"old", "new"} {
		if b, _ := os.ReadFile(filepath.Join(dirs[i], "a.js")); string(b) != want {
			t.Errorf("a.js = %q, want %q", b, want)
		}
		if left, _ := filepath.Glob(filepath.Join(dirs[i], "*.tonic*")); len(left) > 0 {
			t.Errorf("임시 파일이 남음: %v", left)
		}
	}
	ud, _ = setup(true)
	if _, err := run([]string{ud}, t.TempDir()); err == nil {
		t.Fatal("모두 실패했는데 오류가 없다")
	}
}

// 바꿔 끼우는 도중에 막혀도 이미 바꾼 파일을 되돌린다
func TestInstallRollsBack(t *testing.T) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, n := range []string{"a.js", "added.js", "b.js", "manifest.json"} {
		w, _ := zw.Create(n)
		w.Write([]byte("new"))
	}
	zw.Close()
	d := t.TempDir()
	for _, n := range []string{"a.js", "b.js", "manifest.json"} {
		os.WriteFile(filepath.Join(d, n), []byte("old"), 0o644)
	}
	defer func() { rename = os.Rename }()
	rename = func(from, to string) error { // b.js 차례에서 막힌다. 그 순간에도 모든 파일이 제자리에 있어야 한다 (PC가 꺼지는 경우)
		if filepath.Base(to) != "b.js" {
			return os.Rename(from, to)
		}
		for _, n := range []string{"a.js", "b.js", "manifest.json"} {
			if _, err := os.Stat(filepath.Join(d, n)); err != nil {
				t.Errorf("바꾸는 도중 %s 가 없다", n)
			}
		}
		return errors.New("막힘")
	}
	if err := installZip(d, buf.Bytes()); err == nil {
		t.Fatal("오류가 없다")
	}
	for _, n := range []string{"a.js", "b.js", "manifest.json"} {
		if b, _ := os.ReadFile(filepath.Join(d, n)); string(b) != "old" {
			t.Errorf("%s = %q", n, b)
		}
	}
	if fs, _ := os.ReadDir(d); len(fs) != 3 {
		t.Errorf("파일이 남음: %v", fs)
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
