package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
)

// 跨文件变更先保存原快照。启动时若提交未完成，恢复快照并撤销本次日志追加。
type undoBatch struct {
	Before  map[string][]byte
	Removed []string
	Offset  int64
	Append  []byte
}

func (s *Store) journal() string { return filepath.Join(s.data, ".pending-batch") }
func (s *Store) logPath() string { return filepath.Join(s.data, "approvals.jsonl") }

func (s *Store) commitBatch(changes []Document, event *approval, removed ...string) error {
	if len(changes) == 1 && event == nil && len(removed) == 0 {
		return s.save(changes[0])
	}
	undo := undoBatch{Before: make(map[string][]byte), Removed: removed}
	for _, id := range removed {
		before, err := regular(s.path(id))
		if err != nil {
			return err
		}
		undo.Before[id] = before
	}
	for _, d := range changes {
		before, err := regular(s.path(d.DocID))
		if err != nil {
			return err
		}
		undo.Before[d.DocID] = before
	}
	if event != nil {
		data, err := json.Marshal(event)
		if err != nil {
			return err
		}
		undo.Append = append(data, '\n')
		log, err := regular(s.logPath())
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		for len(log) > 0 {
			line, rest, complete := bytes.Cut(log, []byte{'\n'})
			if !complete || !validApproval(line) {
				return ErrCorrupt
			}
			undo.Offset += int64(len(line) + 1)
			log = rest
		}
	}
	data, err := json.Marshal(undo)
	if err != nil {
		return err
	}
	if err = replace(s.journal(), data); err != nil {
		return err
	}
	for _, d := range changes {
		if err = s.save(d); err != nil {
			break
		}
	}
	for _, id := range removed {
		if err != nil {
			break
		}
		if autoSeed(id) {
			if err = replace(s.deletedSeed(id), []byte("1\n")); err != nil {
				break
			}
		}
		err = os.Remove(s.path(id))
	}
	if err == nil && event != nil {
		err = s.appendEvent(undo.Append)
	}
	if err == nil {
		err = os.Remove(s.journal())
	}
	if err != nil {
		s.failure = s.recoverBatch()
		return errors.Join(err, s.failure)
	}
	return nil
}

func (s *Store) appendEvent(data []byte) error {
	f, err := os.OpenFile(s.logPath(), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		return err
	}
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	return errors.Join(err, f.Close())
}

func (s *Store) recoverBatch() error {
	data, err := regular(s.journal())
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var undo undoBatch
	if json.Unmarshal(data, &undo) != nil || len(undo.Before) == 0 || undo.Offset < 0 {
		return ErrCorrupt
	}
	for _, id := range undo.Removed {
		if undo.Before[id] == nil {
			return ErrCorrupt
		}
	}
	for id, snapshot := range undo.Before {
		if _, err := parseDocument(id, snapshot); err != nil {
			return err
		}
		if _, err := regular(s.path(id)); err != nil && !(errors.Is(err, os.ErrNotExist) && slices.Contains(undo.Removed, id)) {
			return err
		}
	}
	if len(undo.Append) > 0 {
		log, err := regular(s.logPath())
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		if int64(len(log)) < undo.Offset || !bytes.HasPrefix(undo.Append, log[undo.Offset:]) {
			return ErrCorrupt
		}
		if int64(len(log)) > undo.Offset {
			if err = os.Truncate(s.logPath(), undo.Offset); err != nil {
				return err
			}
		}
	}
	for id, snapshot := range undo.Before {
		if err := replace(s.path(id), snapshot); err != nil {
			return err
		}
	}
	for _, id := range undo.Removed {
		if autoSeed(id) {
			if err := os.Remove(s.deletedSeed(id)); err != nil && !errors.Is(err, os.ErrNotExist) {
				return err
			}
		}
	}
	return os.Remove(s.journal())
}
