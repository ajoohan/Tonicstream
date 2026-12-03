//go:build !windows

// Windows가 아닌 곳에서는 시험용으로만 쓴다: 폴더는 환경 변수로 받고 안내는 화면에 찍는다.
package main

import (
	"fmt"
	"os"
	"strings"
)

func main() {
	res, err := run(strings.Split(os.Getenv("TONIC_USERDATA"), ";"), os.Getenv("TONIC_DEFAULT"))
	if err != nil {
		fmt.Println("오류:", err)
		os.Exit(1)
	}
	fmt.Printf("latest=%s fresh=%v folder=%s updated=%v uptodate=%v\n", res.Latest, res.Fresh, res.Folder, res.Updated, res.UpToDate)
}
