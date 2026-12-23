package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"

	"moling/internal/durable"
)

// 跨文件变更先保存原快照。启动时若提交未完成，恢复快照并撤销本次日志追加。
type undoBatch struct {
	Before  map[string][]byte
	Offset  int64
	Append  []byte
	Changes []byte
	Created map[string][]byte
}

func (s *Store) journal() string { return filepath.Join(s.data, ".pending-batch") }
func (s *Store) logPath() string { return filepath.Join(s.data, "approvals.jsonl") }

func (s *Store) commitBatch(changes []Document, event *approval) error {
	if len(changes) == 1 && event == nil {
		return s.save(changes[0])
	}
	return s.commitFiles(changes, event, nil, nil)
}

func (s *Store) commitFiles(changes []Document, event *approval, history []byte, created map[int]string) error {
	undo := undoBatch{Before: make(map[string][]byte), Created: make(map[string][]byte)}
	if history != nil {
		before, err := regular(s.path("changesets"))
		if err != nil {
			return err
		}
		undo.Changes = before
		for _, id := range created {
			if _, err := os.Lstat(s.path(id)); !errors.Is(err, os.ErrNotExist) {
				return ErrConflict
			}
			undo.Created[id] = nil
		}
	}
	for _, d := range changes {
		if _, ok := undo.Created[d.DocID]; ok {
			data, err := json.Marshal(d)
			if err != nil {
				return err
			}
			undo.Created[d.DocID] = data
			continue
		}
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
		s.failure = s.recoverBatch()
		return errors.Join(err, s.failure)
	}
	for _, d := range changes {
		if err = s.save(d); err != nil {
			break
		}
	}
	if err == nil && history != nil {
		err = replace(s.path("changesets"), history)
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
	s.failure = durable.SyncDir(s.data)
	return s.failure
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
	if json.Unmarshal(data, &undo) != nil || len(undo.Before)+len(undo.Created) == 0 || undo.Offset < 0 {
		return ErrCorrupt
	}
	for id, snapshot := range undo.Before {
		if _, err := parseDocument(id, snapshot); err != nil {
			return err
		}
		if _, err := regular(s.path(id)); err != nil {
			return err
		}
	}
	if len(undo.Changes) > 0 {
		if _, err := decodeChanges(undo.Changes); err != nil {
			return err
		}
	} else if len(undo.Created) > 0 {
		return ErrCorrupt
	}
	for id, written := range undo.Created {
		if !createdID.MatchString(id) || undo.Before[id] != nil {
			return ErrCorrupt
		}
		if _, err := parseDocument(id, written); err != nil {
			return err
		}
		actual, err := regular(s.path(id))
		if !errors.Is(err, os.ErrNotExist) && (err != nil || !bytes.Equal(written, actual)) {
			return ErrCorrupt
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
	for id := range undo.Created {
		if err := os.Remove(s.path(id)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	if len(undo.Changes) > 0 {
		if err := replace(s.path("changesets"), undo.Changes); err != nil {
			return err
		}
	}
	if err := os.Remove(s.journal()); err != nil {
		return err
	}
	return durable.SyncDir(s.data)
}
