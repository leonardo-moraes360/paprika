package server

import (
	"context"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

const (
	ImportedAgentName = "Agente importado"
	importedAgentHint = "PAPRIKA_TOKEN"
	encryptTimeout    = 10 * time.Minute
)

func (l *login) dbPath() string { return strings.TrimSuffix(l.path, ".keys") }

func (l *login) encryptionBody() *jsonv.Object {
	state := "plain"
	switch {
	case l.migrating:
		state = "migrating"
	case l.encrypted:
		state = "encrypted"
	}
	body := jsonv.NewObject("state", state, "canEncrypt", !l.encrypted && !l.migrating && l.encrypt != nil, "plainCopy", nil)
	if copies := PlainCopies(l.dbPath()); len(copies) > 0 {
		body.Set("plainCopy", filepath.Base(copies[len(copies)-1]))
	}
	return body
}

func (l *login) handleEncrypt(c *gin.Context) {
	var in struct {
		Password string `json:"password"`
	}
	if !readAuthBody(c, &in) || !l.requirePerson(c) {
		return
	}
	if !l.verifyPassword(c, in.Password) {
		return
	}
	l.mu.Lock()
	if l.encrypted || l.migrating || l.encrypt == nil || l.ks == nil {
		msg := "this database is already encrypted"
		if l.migrating {
			msg = "the database is being encrypted"
		} else if l.encrypt == nil || l.ks == nil {
			msg = "encryption is not available here"
		}
		l.mu.Unlock()
		send(c.Writer, http.StatusConflict, errBody(msg), "")
		return
	}
	key := l.ks.Key(DBKey)
	if key == nil {
		key = randomKey()
		l.ks.SetKey(DBKey, key)
		if err := l.ks.Save(l.path); err != nil {
			l.mu.Unlock()
			send(c.Writer, http.StatusInternalServerError, errBody("saving the keystore: "+err.Error()), "")
			return
		}
	}
	l.migrating = true
	l.mu.Unlock()

	l.logf("cripto: cifrando o banco (de " + remoteHost(c.Request) + ")")
	if l.detach != nil {
		l.detach()
	}
	ctx, cancel := context.WithTimeout(context.Background(), encryptTimeout)
	store, team, plain, err := l.encrypt(ctx, key)
	cancel()
	if store != nil {
		l.store.Store(store)
		if l.attach != nil {
			l.attach(store, team)
		}
	}
	imported := false
	if err == nil {
		imported = l.importAccessToken()
	}
	l.mu.Lock()
	l.migrating = false
	if err == nil {
		l.encrypted = true
	}
	body := l.encryptionBody()
	l.mu.Unlock()
	if err != nil {
		l.logf("cripto: a migração parou; o banco em texto claro continua o oficial: " + err.Error())
		send(c.Writer, http.StatusInternalServerError, jsonv.NewObject("error", err.Error(), "encryption", body), "")
		return
	}
	l.logf("cripto: banco cifrado; cópia em texto claro em " + plain)
	send(c.Writer, http.StatusOK, jsonv.NewObject("encryption", body, "importedAgent", imported), "")
}

func (l *login) importAccessToken() bool {
	db := l.db()
	if db == nil || l.access == nil || !l.access.enabled() {
		return false
	}
	hash := agentHash(l.access.token)
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM agent_tokens WHERE hash = ?`, hash).Scan(&n); err != nil || n > 0 {
		return false
	}
	_, err := db.Exec(`INSERT INTO agent_tokens (id, name, hash, hint, scope, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		core.NewID(), ImportedAgentName, hash, importedAgentHint, ScopeEditor, l.now().UnixMilli(), nil)
	if err != nil {
		l.logf("cripto: não foi possível importar o token antigo: " + err.Error())
		return false
	}
	l.logf("cripto: PAPRIKA_TOKEN importado como o agente \"" + ImportedAgentName + "\"")
	return true
}

func (l *login) handleDeletePlainCopy(c *gin.Context) {
	if c.Request.Method != http.MethodPost {
		send(c.Writer, http.StatusMethodNotAllowed, errBody("method not allowed"), "")
		return
	}
	if !l.requirePerson(c) {
		return
	}
	l.mu.Lock()
	ready := l.encrypted && !l.migrating
	l.mu.Unlock()
	if !ready {
		send(c.Writer, http.StatusConflict, errBody("encrypt the database before deleting its plain copy"), "")
		return
	}
	removed, err := RemovePlainCopies(l.dbPath())
	if err != nil {
		send(c.Writer, http.StatusInternalServerError, errBody(err.Error()), "")
		return
	}
	names := make([]any, len(removed))
	for i, n := range removed {
		names[i] = n
	}
	l.logf("cripto: cópia em texto claro apagada a pedido do dono")
	send(c.Writer, http.StatusOK, jsonv.NewObject("removed", names), "")
}
