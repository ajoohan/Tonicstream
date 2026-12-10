//go:build windows

package main

import (
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
)

const (
	mbOK       = 0x0
	mbYesNo    = 0x4
	mbIconErr  = 0x10
	mbIconQ    = 0x20
	mbIconInfo = 0x40
	mbTopmost  = 0x40000
	idYes      = 6
)

const title = "Tonicstream 설치"

func msgBox(text string, flags uintptr) int {
	t, _ := syscall.UTF16PtrFromString(text)
	c, _ := syscall.UTF16PtrFromString(title)
	r, _, _ := user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), flags|mbTopmost)
	return int(r)
}

// 폴더 선택 창에 붙여 넣을 수 있게 경로를 클립보드에 복사한다
func setClipboard(text string) bool {
	u, err := syscall.UTF16FromString(text)
	if err != nil {
		return false
	}
	if r, _, _ := user32.NewProc("OpenClipboard").Call(0); r == 0 {
		return false
	}
	defer user32.NewProc("CloseClipboard").Call()
	user32.NewProc("EmptyClipboard").Call()
	size := uintptr(len(u) * 2)
	h, _, _ := kernel32.NewProc("GlobalAlloc").Call(0x0002, size) // GMEM_MOVEABLE
	if h == 0 {
		return false
	}
	p, _, _ := kernel32.NewProc("GlobalLock").Call(h)
	if p == 0 {
		return false
	}
	kernel32.NewProc("RtlMoveMemory").Call(p, uintptr(unsafe.Pointer(&u[0])), size)
	kernel32.NewProc("GlobalUnlock").Call(h)
	r, _, _ := user32.NewProc("SetClipboardData").Call(13, h) // CF_UNICODETEXT
	return r != 0
}

func firstExisting(paths ...string) string {
	for _, p := range paths {
		if p == "" {
			continue
		}
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	return ""
}

func join(base string, parts ...string) string {
	if base == "" {
		return ""
	}
	return filepath.Join(append([]string{base}, parts...)...)
}

var (
	local = os.Getenv("LOCALAPPDATA")
	pf    = os.Getenv("ProgramFiles")
	pf86  = os.Getenv("ProgramFiles(x86)")
)

func edgeExe() string {
	return firstExisting(join(pf86, `Microsoft\Edge\Application\msedge.exe`), join(pf, `Microsoft\Edge\Application\msedge.exe`), join(local, `Microsoft\Edge\Application\msedge.exe`))
}
func chromeExe() string {
	return firstExisting(join(pf, `Google\Chrome\Application\chrome.exe`), join(pf86, `Google\Chrome\Application\chrome.exe`), join(local, `Google\Chrome\Application\chrome.exe`))
}

func hidden(cmd *exec.Cmd) *exec.Cmd {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
	return cmd
}

// 이 프로그램을 설치 폴더 옆에 복사해 둔다 (바탕화면 바로가기가 가리킬 곳, 다음 업데이트 때 다시 받지 않아도 되게)
func keepSelf(home string) string {
	self, err := os.Executable()
	if err != nil {
		return ""
	}
	dest := filepath.Join(home, "Tonicstream-Setup.exe")
	if strings.EqualFold(filepath.Clean(self), filepath.Clean(dest)) {
		return dest
	}
	in, err := os.Open(self)
	if err != nil {
		return ""
	}
	defer in.Close()
	os.MkdirAll(home, 0o755)
	tmp := dest + ".tonicnew"
	out, err := os.Create(tmp)
	if err != nil {
		return ""
	}
	_, err = io.Copy(out, in)
	out.Close()
	if err != nil || os.Rename(tmp, dest) != nil {
		os.Remove(tmp)
		return ""
	}
	return dest
}

// 바탕화면 "Tonicstream 업데이트" 바로가기. 이미 있고 가리키는 파일도 있으면 그대로 둔다.
func shortcut(target string, ask bool) {
	if target == "" {
		return
	}
	desk, err := os.UserHomeDir()
	if err != nil {
		return
	}
	// 바탕화면 위치는 OneDrive 등으로 옮겨졌을 수 있어 셸에 물어본다
	lnkDir := filepath.Join(desk, "Desktop")
	if out, err := hidden(exec.Command("powershell.exe", "-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')")).Output(); err == nil {
		if d := strings.TrimSpace(string(out)); d != "" {
			lnkDir = d
		}
	}
	lnk := filepath.Join(lnkDir, "Tonicstream 업데이트.lnk")
	q := func(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
	if _, err := os.Stat(lnk); err == nil {
		out, _ := hidden(exec.Command("powershell.exe", "-NoProfile", "-Command", "(New-Object -ComObject WScript.Shell).CreateShortcut("+q(lnk)+").TargetPath")).Output()
		if t := strings.TrimSpace(string(out)); t != "" && firstExisting(t) != "" {
			return
		}
	} else if ask && msgBox("다음부터 쉽게 업데이트할 수 있게 바탕화면에 \"Tonicstream 업데이트\" 바로가기를 만들까요?", mbYesNo|mbIconQ) != idYes {
		return
	}
	hidden(exec.Command("powershell.exe", "-NoProfile", "-Command",
		"$s=(New-Object -ComObject WScript.Shell).CreateShortcut("+q(lnk)+");$s.TargetPath="+q(target)+";$s.WorkingDirectory="+q(filepath.Dir(target))+";$s.Description='Tonicstream 설치·업데이트';$s.Save()")).Run()
}

// Windows "인터넷 옵션"의 프록시 설정 (회사망 등). 자동 구성 스크립트(PAC)는 지원하지 않는다.
func systemProxy() func(*http.Request) (*url.URL, error) {
	var key syscall.Handle
	path, _ := syscall.UTF16PtrFromString(`Software\Microsoft\Windows\CurrentVersion\Internet Settings`)
	if syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, path, 0, syscall.KEY_READ, &key) != nil {
		return http.ProxyFromEnvironment
	}
	defer syscall.RegCloseKey(key)
	read := func(name string) ([]byte, uint32) {
		n, _ := syscall.UTF16PtrFromString(name)
		var typ, size uint32
		if syscall.RegQueryValueEx(key, n, nil, &typ, nil, &size) != nil || size == 0 {
			return nil, 0
		}
		buf := make([]byte, size)
		if syscall.RegQueryValueEx(key, n, nil, &typ, &buf[0], &size) != nil {
			return nil, 0
		}
		return buf[:size], typ
	}
	en, _ := read("ProxyEnable")
	if len(en) < 4 || en[0] == 0 {
		return http.ProxyFromEnvironment
	}
	raw, typ := read("ProxyServer")
	if typ != syscall.REG_SZ || len(raw) < 2 {
		return http.ProxyFromEnvironment
	}
	u16 := unsafe.Slice((*uint16)(unsafe.Pointer(&raw[0])), len(raw)/2)
	server := syscall.UTF16ToString(u16)
	// "host:port" 또는 "http=host:port;https=host:port"
	pick := server
	for _, part := range strings.Split(server, ";") {
		if kv := strings.SplitN(part, "=", 2); len(kv) == 2 && strings.EqualFold(kv[0], "https") {
			pick = kv[1]
		}
	}
	if strings.Contains(pick, "=") {
		for _, part := range strings.Split(server, ";") {
			if kv := strings.SplitN(part, "=", 2); len(kv) == 2 && strings.EqualFold(kv[0], "http") {
				pick = kv[1]
			}
		}
	}
	if !strings.Contains(pick, "://") {
		pick = "http://" + pick
	}
	pu, err := url.Parse(pick)
	if err != nil || pu.Host == "" {
		return http.ProxyFromEnvironment
	}
	return func(*http.Request) (*url.URL, error) { return pu, nil }
}

func main() {
	// 시험용 설정은 Windows판에서 쓰지 않는다 (다른 서버에서 받게 바뀌지 않도록)
	os.Unsetenv("TONIC_SITE")
	os.Unsetenv("TONIC_FORCE")
	proxy = systemProxy()
	// 두 번 눌러도 하나만 돈다 (같은 폴더를 동시에 바꾸지 않게)
	name, _ := syscall.UTF16PtrFromString(`Local\TonicstreamSetup`)
	if h, _, e := kernel32.NewProc("CreateMutexW").Call(0, 0, uintptr(unsafe.Pointer(name))); h == 0 || e == syscall.ERROR_ALREADY_EXISTS {
		msgBox("Tonicstream 설치 프로그램이 이미 실행 중입니다.\n\n잠시 기다리면 결과 창이 뜹니다.", mbIconInfo)
		return
	}
	home := filepath.Join(local, "Tonicstream")
	var userData []string
	for _, d := range []string{`Microsoft\Edge\User Data`, `Microsoft\Edge Beta\User Data`, `Microsoft\Edge Dev\User Data`, `Microsoft\Edge SxS\User Data`,
		`Google\Chrome\User Data`, `Google\Chrome Beta\User Data`, `Google\Chrome Dev\User Data`, `Google\Chrome SxS\User Data`} {
		userData = append(userData, join(local, d))
	}
	res, err := run(userData, filepath.Join(home, "extension"))
	if err != nil {
		msgBox("설치하지 못했습니다.\n\n"+err.Error()+"\n\n잠시 뒤 다시 실행해 보세요. 계속 안 되면 담당자에게 이 화면을 보내 주세요.", mbIconErr)
		os.Exit(1)
	}
	self := keepSelf(home)
	if !res.Fresh {
		shortcut(self, false)
		if len(res.Updated) > 0 {
			msgBox("Tonicstream을 "+res.Latest+" 버전으로 바꿨습니다.\n\n브라우저에서 Tonicstream 아이콘을 누르고 맨 위의 [지금 적용]을 눌러 주세요.\n(또는 브라우저를 껐다 켜기)", mbIconInfo)
		} else {
			msgBox("이미 최신 버전("+res.Latest+")입니다.", mbIconInfo)
		}
		return
	}
	// 처음 설치: 확장 화면을 열고, 폴더 경로를 복사해 두고, 남은 두 단계를 안내한다
	copied := setClipboard(res.Folder)
	opened := []string{}
	if e := edgeExe(); e != "" && hidden(exec.Command(e, "edge://extensions")).Start() == nil {
		opened = append(opened, "Edge")
	}
	if c := chromeExe(); c != "" && msgBox("이 PC에 Chrome도 있습니다. Chrome에도 설치할까요?\n(같은 폴더를 함께 씁니다)", mbYesNo|mbIconQ) == idYes {
		if hidden(exec.Command(c, "chrome://extensions")).Start() == nil {
			opened = append(opened, "Chrome")
		}
	}
	where := "브라우저 주소창에 edge://extensions (Chrome은 chrome://extensions)를 입력하고"
	if len(opened) > 0 {
		where = strings.Join(opened, "·") + " 확장 화면에서 (안 보이면 주소창에 edge://extensions, Chrome은 chrome://extensions)"
	}
	paste := "폴더 선택 창 위쪽 주소칸에 Ctrl+V(경로를 복사해 두었습니다) → Enter → [폴더 선택]"
	if !copied {
		paste = "아래 폴더를 찾아 [폴더 선택]"
	}
	msgBox("Tonicstream 파일을 설치했습니다. 이제 처음 한 번만 두 단계가 남았습니다.\n\n"+
		where+"\n"+
		"  1) [개발자 모드]를 켭니다 (Edge는 왼쪽 아래, Chrome은 오른쪽 위)\n"+
		"  2) [압축 풀린 항목 로드]를 누르고 "+paste+"\n\n"+
		"설치 폴더:\n"+res.Folder+"\n\n"+
		"이 폴더는 지우거나 옮기지 마세요. 다음 업데이트는 이 프로그램이나 바탕화면 \"Tonicstream 업데이트\"를 다시 실행하면 됩니다.", mbIconInfo)
	shortcut(self, true)
}
