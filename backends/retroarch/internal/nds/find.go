package nds

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// Find reads the ROM file of the running game: `path` if given, else the one in RetroArch's
// history with the same name. crc (0 = unknown) is RetroArch's CRC32 of the running game:
// a file that doesn't match is refused.
func Find(path, name string, crc uint32) (data []byte, from string, err error) {
	paths := []string{path}
	if path == "" {
		paths = history(name)
	}
	if len(paths) == 0 {
		return nil, "", errors.New("not found in RetroArch's history: give it with -rom")
	}
	for _, p := range paths {
		data, err = readROM(p)
		if err == nil && crc != 0 && PartialCRC(data) != crc {
			err = fmt.Errorf("%s is not the running game (different CRC32)", p)
		}
		if err == nil {
			return data, p, nil
		}
	}
	return nil, "", err
}

// RetroArch writes a file inside an archive as "file.zip#name.nds".
func readROM(path string) ([]byte, error) {
	file, inner, _ := strings.Cut(path, "#")
	if !strings.EqualFold(filepath.Ext(file), ".zip") {
		return os.ReadFile(path)
	}
	z, err := zip.OpenReader(file)
	if err != nil {
		return nil, err
	}
	defer z.Close()
	for _, f := range z.File {
		if f.Name == inner || inner == "" && strings.EqualFold(filepath.Ext(f.Name), ".nds") {
			if f.UncompressedSize64 > 1<<30 {
				return nil, fmt.Errorf("%s: too large", path)
			}
			r, err := f.Open()
			if err != nil {
				return nil, err
			}
			defer r.Close()
			return io.ReadAll(io.LimitReader(r, 1<<30))
		}
	}
	return nil, fmt.Errorf("%s: no .nds file inside", path)
}

// configDirs: where RetroArch keeps its files on this system.
func configDirs() []string {
	home, _ := os.UserHomeDir()
	switch runtime.GOOS {
	case "windows":
		return []string{filepath.Join(os.Getenv("APPDATA"), "RetroArch"), `C:\RetroArch-Win64`, `C:\RetroArch`}
	case "darwin":
		return []string{filepath.Join(home, "Library/Application Support/RetroArch")}
	}
	conf := os.Getenv("XDG_CONFIG_HOME")
	if conf == "" {
		conf = filepath.Join(home, ".config")
	}
	return []string{filepath.Join(conf, "retroarch"),
		filepath.Join(home, ".var/app/org.libretro.RetroArch/config/retroarch"),
		filepath.Join(home, "snap/retroarch/current/.config/retroarch")}
}

func history(name string) (out []string) {
	for _, dir := range configDirs() {
		for _, sub := range []string{"", "playlists", "playlists/builtin"} {
			b, err := os.ReadFile(filepath.Join(dir, sub, "content_history.lpl"))
			if err != nil {
				continue
			}
			out = append(out, historyPaths(b, name)...)
		}
	}
	return out
}

// The content's name, as GET_STATUS tells it, is the file's name without the extension.
func historyPaths(list []byte, name string) (out []string) {
	var h struct {
		Items []struct {
			Path string `json:"path"`
		} `json:"items"`
	}
	if json.Unmarshal(list, &h) != nil {
		return nil
	}
	for _, it := range h.Items {
		file, inner, _ := strings.Cut(it.Path, "#")
		for _, n := range []string{file, inner} {
			n = n[strings.LastIndexAny(n, `/\`)+1:]
			if n != "" && strings.TrimSuffix(n, filepath.Ext(n)) == name {
				out = append(out, it.Path)
				break
			}
		}
	}
	return out
}
