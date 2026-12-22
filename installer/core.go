// Tonicstream 설치·업데이트 프로그램 (Windows)
//
// 하는 일
//  1. 이 PC의 Edge·Chrome에 이미 불러온 Tonicstream 폴더를 찾는다 (브라우저 설정 파일을 읽기만 한다).
//  2. 사이트에서 최신 ZIP을 받아 그 폴더(없으면 %LOCALAPPDATA%\Tonicstream\extension)를 새 버전으로 바꾼다.
//     지울 때는 지난번 목록(files.txt)에 있던 파일만 지운다. 폴더의 다른 파일은 건드리지 않는다.
//  3. 처음 설치라면 확장 화면을 열고, 폴더 경로를 클립보드에 복사해 남은 두 단계를 안내한다.
//     (스토어 밖 확장은 브라우저 규칙상 개발자 모드를 켜고 폴더를 직접 골라야 한다. 이 프로그램은 그 규칙을 우회하지 않는다.)
//
// 브라우저 설정은 바꾸지 않고, 예약 작업·백그라운드 실행도 만들지 않는다. 누를 때만 동작한다.
package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const defaultSite = "https://stream.plustonic.com"

func site() string {
	if s := os.Getenv("TONIC_SITE"); s != "" {
		return strings.TrimRight(s, "/")
	}
	return defaultSite
}

// proxy: Windows에서는 시스템 프록시 설정을 읽어 넣는다 (main_windows.go). 그 밖에서는 환경 변수.
var proxy = http.ProxyFromEnvironment

var client = &http.Client{Timeout: 3 * time.Minute, Transport: &http.Transport{Proxy: func(r *http.Request) (*url.URL, error) { return proxy(r) }}}

// Windows 프록시 설정 글자를 주소로 바꾼다: "host:port" 또는 "http=host:port;https=host:port;socks=host:port".
// https → http → socks 순으로 고른다. 쓸 수 있는 항목이 없으면 nil (프록시 없이 연결).
func parseProxy(server string) *url.URL {
	entries := map[string]string{}
	for _, part := range strings.Split(server, ";") {
		part = strings.TrimSpace(part)
		if k, v, ok := strings.Cut(part, "="); ok {
			entries[strings.ToLower(strings.TrimSpace(k))] = strings.TrimSpace(v)
		} else if part != "" {
			entries["all"] = part
		}
	}
	for _, k := range []string{"https", "http", "all", "socks"} {
		v := entries[k]
		if v == "" {
			continue
		}
		if !strings.Contains(v, "://") {
			if k == "socks" {
				v = "socks5://" + v
			} else {
				v = "http://" + v
			}
		}
		if u, err := url.Parse(v); err == nil && u.Host != "" {
			return u
		}
	}
	return nil
}

func get(u string) ([]byte, error) {
	resp, err := client.Get(u)
	if err != nil {
		return nil, fmt.Errorf("인터넷 연결을 확인해 주세요 (%v)", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("서버 응답 %d: %s", resp.StatusCode, u)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 200<<20))
}

func latestVersion() (string, error) {
	b, err := get(site() + "/version.json?t=" + strconv.FormatInt(time.Now().UnixNano(), 10))
	if err != nil {
		return "", err
	}
	var v struct{ Version string }
	if json.Unmarshal(b, &v) != nil || !validVersion(v.Version) {
		return "", errors.New("새 버전 정보를 읽지 못했습니다")
	}
	return v.Version, nil
}

func validVersion(v string) bool {
	p := strings.Split(v, ".")
	if len(p) < 2 || len(p) > 4 {
		return false
	}
	for _, x := range p {
		if _, err := strconv.Atoi(x); err != nil || len(x) > 5 {
			return false
		}
	}
	return true
}

// a가 b보다 새 버전이면 true
func newer(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < len(x) || i < len(y); i++ {
		var p, q int
		if i < len(x) {
			p, _ = strconv.Atoi(x[i])
		}
		if i < len(y) {
			q, _ = strconv.Atoi(y[i])
		}
		if p != q {
			return p > q
		}
	}
	return false
}

// 폴더에 있는 Tonicstream의 버전. Tonicstream 폴더가 아니면 "".
func folderVersion(dir string) string {
	b, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		return ""
	}
	b = bytes.TrimPrefix(b, []byte("\xef\xbb\xbf"))
	var m struct{ Name, Version string }
	if json.Unmarshal(b, &m) != nil || !strings.Contains(m.Name, "Tonicstream") {
		return ""
	}
	return m.Version
}

// 브라우저 사용자 폴더(User Data)들의 각 프로필 설정에서, 압축을 풀어 불러온 Tonicstream 폴더를 찾는다.
func findInstalls(userDataDirs []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, ud := range userDataDirs {
		profiles, _ := os.ReadDir(ud)
		for _, p := range profiles {
			if !p.IsDir() || (p.Name() != "Default" && !strings.HasPrefix(p.Name(), "Profile ")) {
				continue
			}
			for _, f := range []string{"Secure Preferences", "Preferences"} {
				b, err := os.ReadFile(filepath.Join(ud, p.Name(), f))
				if err != nil {
					continue
				}
				var prefs struct {
					Extensions struct {
						Settings map[string]struct {
							Path string `json:"path"`
						} `json:"settings"`
					} `json:"extensions"`
				}
				if json.Unmarshal(b, &prefs) != nil {
					continue
				}
				for _, s := range prefs.Extensions.Settings {
					if !filepath.IsAbs(s.Path) || folderVersion(s.Path) == "" {
						continue
					}
					key := strings.ToLower(filepath.Clean(s.Path))
					if !seen[key] {
						seen[key] = true
						out = append(out, filepath.Clean(s.Path))
					}
				}
			}
		}
	}
	return out
}

// ZIP의 파일 경로가 폴더 밖을 가리키지 않는지
func safeRel(name string) (string, bool) {
	r := strings.ReplaceAll(name, "\\", "/")
	if r == "" || strings.HasPrefix(r, "/") || strings.Contains(r, ":") {
		return "", false
	}
	for _, part := range strings.Split(r, "/") {
		if part == ".." {
			return "", false
		}
	}
	return r, true
}

var rename = os.Rename // 시험에서 실패를 흉내 낼 수 있게

// dir을 ZIP의 내용으로 바꾼다. 지난 목록(files.txt)에 있었고 새 버전에 없는 파일만 지운다.
// manifest.json(버전)은 맨 마지막에 바꿔, 브라우저가 새 버전을 알아챌 때 다른 파일은 이미 모두 바뀌어 있게 한다.
func installZip(dir string, zipData []byte) error {
	zr, err := zip.NewReader(bytes.NewReader(zipData), int64(len(zipData)))
	if err != nil {
		return errors.New("내려받은 파일이 올바르지 않습니다")
	}
	var manifest *zip.File
	keep := map[string]bool{}
	for _, f := range zr.File {
		if r, ok := safeRel(f.Name); ok && !f.FileInfo().IsDir() {
			keep[strings.ToLower(r)] = true
			if r == "manifest.json" {
				manifest = f
			}
		}
	}
	if manifest == nil {
		return errors.New("내려받은 파일에 manifest.json이 없습니다")
	}
	var old []string
	if b, err := os.ReadFile(filepath.Join(dir, "files.txt")); err == nil {
		for _, l := range strings.Split(strings.ReplaceAll(string(b), "\r", ""), "\n") {
			if r, ok := safeRel(strings.TrimSpace(strings.TrimPrefix(l, "\ufeff"))); ok {
				old = append(old, r)
			}
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	// 1) 새 파일을 모두 임시 이름으로 먼저 쓴다. 하나라도 못 쓰면 지금 파일은 건드리지 않고 그만둔다.
	//    옛 파일도 미리 복사해 둔다. 바꿀 때는 이름 바꾸기 한 번이면 되므로, 그 순간 PC가 꺼져도 파일이 비는 일이 없다.
	type item struct {
		rel, tmp, dest, bak string
		had                 bool // 전에도 있던 파일
	}
	var items []item
	defer func() {
		for _, it := range items {
			os.Remove(it.tmp)
			os.Remove(it.bak)
		}
	}()
	stage := func(f *zip.File, r string) error {
		dest := filepath.Join(dir, filepath.FromSlash(r))
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return err
		}
		if st, err := os.Stat(dest); err == nil && st.IsDir() {
			return errors.New("같은 이름의 폴더가 있습니다")
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		defer rc.Close()
		it := item{rel: r, tmp: dest + ".tonicnew", dest: dest, bak: dest + ".tonicold"}
		w, err := os.Create(it.tmp)
		if err != nil {
			return err
		}
		items = append(items, it)
		_, err = io.Copy(w, rc)
		if e := w.Close(); err == nil {
			err = e
		}
		if err != nil {
			return err
		}
		b, err := os.ReadFile(dest)
		if os.IsNotExist(err) {
			return nil
		}
		if err != nil {
			return err
		}
		items[len(items)-1].had = true
		return os.WriteFile(it.bak, b, 0o644)
	}
	for _, f := range zr.File {
		r, ok := safeRel(f.Name)
		if !ok || f.FileInfo().IsDir() || f == manifest {
			continue
		}
		if err := stage(f, r); err != nil {
			return fmt.Errorf("파일을 바꾸지 못했습니다 (%s): %v", r, err)
		}
	}
	if err := stage(manifest, "manifest.json"); err != nil { // 맨 마지막에 바꾸도록 끝에 둔다
		return fmt.Errorf("파일을 바꾸지 못했습니다 (manifest.json): %v", err)
	}
	// 2) 모두 준비됐으면 이름을 바꿔 끼운다. 도중에 막히면 이미 바꾼 것까지 옛 파일로 되돌린다 (새 것과 옛 것이 섞이지 않게).
	for i, it := range items {
		if err := rename(it.tmp, it.dest); err != nil {
			for _, d := range items[:i] {
				if d.had {
					os.Rename(d.bak, d.dest)
				} else {
					os.Remove(d.dest)
				}
			}
			return fmt.Errorf("파일을 바꾸지 못했습니다 (%s): %v", it.rel, err)
		}
	}
	for _, r := range old {
		if keep[strings.ToLower(r)] {
			continue
		}
		p := filepath.Join(dir, filepath.FromSlash(r))
		if st, err := os.Stat(p); err == nil && st.Mode().IsRegular() {
			os.Remove(p)
		}
	}
	return nil
}

type result struct {
	Latest   string
	Updated  []string // 새 버전으로 바꾼 폴더
	UpToDate []string // 이미 최신이던 폴더
	Failed   []string // 바꾸지 못한 폴더와 이유
	Fresh    bool     // 브라우저에 불러온 폴더가 없어 새로 설치함
	Folder   string   // 안내에 쓸 폴더 (처음 설치한 폴더 또는 찾은 첫 폴더)
}

// 핵심 동작: 찾은 폴더(없으면 기본 폴더)를 최신으로 맞춘다
func run(userDataDirs []string, defaultDir string) (*result, error) {
	latest, err := latestVersion()
	if err != nil {
		return nil, err
	}
	res := &result{Latest: latest}
	targets := findInstalls(userDataDirs)
	if len(targets) == 0 {
		targets = []string{defaultDir}
		res.Fresh = true
	}
	res.Folder = targets[0]
	var zipData []byte
	for _, dir := range targets {
		cur := folderVersion(dir)
		if cur != "" && !newer(latest, cur) && os.Getenv("TONIC_FORCE") == "" {
			res.UpToDate = append(res.UpToDate, dir)
			continue
		}
		if zipData == nil {
			if zipData, err = get(site() + "/tonicstream-extension.zip?t=" + strconv.FormatInt(time.Now().UnixNano(), 10)); err != nil {
				return nil, err
			}
		}
		if err := installZip(dir, zipData); err != nil {
			// 한 폴더가 안 되어도 나머지는 계속 바꾼다
			res.Failed = append(res.Failed, dir+"\n  "+err.Error())
			continue
		}
		res.Updated = append(res.Updated, dir)
	}
	if len(res.Failed) == len(targets) {
		return nil, errors.New(strings.Join(res.Failed, "\n"))
	}
	return res, nil
}
