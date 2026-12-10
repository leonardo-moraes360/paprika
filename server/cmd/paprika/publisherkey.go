package main

import (
	"crypto/ed25519"
	"errors"
	"fmt"
	"io/fs"
	"os"

	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

func (r *serverRun) publisherKey() (ed25519.PrivateKey, []libpkg.Rotation, error) {
	path := r.dbPath + libpkg.KeySuffix
	var key ed25519.PrivateKey
	if r.login != nil {
		v := r.currentVault()
		if v == nil {
			return nil, nil, server.ErrLocked
		}
		res, err := libpkg.EnsureVaultKey(v, path)
		if err != nil {
			return nil, nil, err
		}
		logPublisherKey(res, path)
		key = res.Key
	} else {
		var err error
		if key, _, err = libpkg.LoadOrCreateKey(path); err != nil {
			return nil, nil, err
		}
	}
	rs, err := libpkg.LoadRotations(path)
	return key, rs, err
}

func importPublisherKey(v server.Vault, dbPath string) {
	path := dbPath + libpkg.KeySuffix
	if len(v.Key(libpkg.VaultKey)) > 0 {
		return
	}
	if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
		return
	}
	res, err := libpkg.EnsureVaultKey(v, path)
	if err != nil {
		logf("bibliotecas: não deu para guardar a chave de publicador no chaveiro: " + err.Error())
		return
	}
	logPublisherKey(res, path)
}

func logPublisherKey(res libpkg.VaultResult, path string) {
	fp := libpkg.KeyFingerprint(res.Key.Public().(ed25519.PublicKey))
	switch {
	case res.Imported:
		logf(fmt.Sprintf("bibliotecas: a chave de publicador %s (impressão %s) foi para o chaveiro e entra nos backups; apague o arquivo quando um backup novo existir", path, fp))
	case res.Created:
		logf(fmt.Sprintf("bibliotecas: chave de publicador criada no chaveiro (impressão %s); ela entra nos backups", fp))
	}
}
