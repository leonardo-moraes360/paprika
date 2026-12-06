package main

import (
	"bufio"
	"crypto/ed25519"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/leonardo-moraes360/paprika/server/internal/federation/ap"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

// federationRisks is the consent text, version server.FederationConsentVersion (ADR 0020 section 7). A change to what
// federation exposes raises the version and changes this text.
const federationRisks = `Federação (F2P): o que você liga

- Este Paprika passa a ter um endereço público (PAPRIKA_FEDERATION_URL) onde qualquer pessoa ou servidor
  da internet lê as bibliotecas que você publicar fora: nome, descrição, notas de versão e os pacotes
  .paprika-lib com os componentes. Publicar fora é um ato por biblioteca (paprika federation publish).
- O listener de federação é separado do app: o canvas, /api, /ws e /mcp continuam só neste computador.
  Ele recebe tráfego da internet; ponha um proxy reverso com TLS (ou um túnel) na frente.
- Quem segue uma biblioteca guarda as versões que já recebeu. Retirar (withdraw) avisa e responde 410,
  mas não apaga cópias que já saíram. Não existe remoção central.
- Conteúdo de fora é não confiável: pode trazer instruções para agentes e licenças diferentes.
- Para desligar: paprika federation off (o listener para de responder na hora) ou PAPRIKA_FEDERATION=off.
`

const consentPhrase = "entendo os riscos"

type federationOptions struct {
	DB      string
	Action  string
	Library string
	Handle  string
	License string
	Author  string
	Yes     bool
}

func newFederationCmd(h handlers) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "federation",
		Short: "Liga, desliga e publica bibliotecas na federação ActivityPub (F2P, opt-in)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return usageError{message: "uso: paprika federation consent|off|status|publish|withdraw (veja paprika federation --help)"}
		},
	}
	sub := func(use, short, long string, nargs int, extra func(*cobra.Command, *federationOptions)) *cobra.Command {
		var o federationOptions
		c := &cobra.Command{
			Use:   use,
			Short: short,
			Long:  long,
			Args: func(cmd *cobra.Command, args []string) error {
				if len(args) != nargs {
					return usageError{message: "uso: paprika federation " + use}
				}
				return nil
			},
			RunE: func(cmd *cobra.Command, args []string) error {
				o.Action = strings.Fields(use)[0]
				if nargs == 1 {
					o.Library = args[0]
				}
				return h.federation(o)
			},
		}
		addDBFlag(c, &o.DB)
		if extra != nil {
			extra(c, &o)
		}
		return c
	}
	cmd.AddCommand(
		sub("consent", "Mostra os riscos e liga a federação depois do seu aceite",
			"Mostra o que a federação expõe e pede que você digite \""+consentPhrase+"\". O aceite fica registrado\n"+
				"no banco (quem, quando e a versão do texto); só então serve --federation-listen sobe o listener.", 0,
			func(c *cobra.Command, o *federationOptions) {
				c.Flags().BoolVar(&o.Yes, "i-understand-the-risks", false, "Aceita sem perguntar (para scripts); o texto dos riscos ainda é mostrado")
			}),
		sub("off", "Desliga a federação (apaga o aceite)", "Desliga a federação: o listener para de responder na hora e não sobe mais até um novo aceite.", 0, nil),
		sub("status", "Mostra o aceite e as bibliotecas publicadas fora", "", 0, nil),
		sub("publish ID_DA_BIBLIOTECA", "Publica uma biblioteca local como ator @handle@domínio",
			"Publica fora uma biblioteca local já publicada: vira o ator @handle@domínio no listener de federação,\n"+
				"com as versões no outbox e os pacotes assinados. Uma biblioteca que veio de fora não é publicada de novo.", 1,
			func(c *cobra.Command, o *federationOptions) {
				c.Flags().StringVar(&o.Handle, "handle", "", "Nome do ator (1 a 30 letras minúsculas, dígitos ou _)")
				c.Flags().StringVar(&o.License, "license", "", "Licença em expressão SPDX (ex.: MIT, CC-BY-4.0)")
				c.Flags().StringVar(&o.Author, "author", "", "Nome do autor nos pacotes")
			}),
		sub("withdraw ID_DA_BIBLIOTECA", "Retira uma biblioteca da federação (responde 410)", "", 1, nil),
	)
	return cmd
}

func federationLocked() bool { return strings.EqualFold(os.Getenv("PAPRIKA_FEDERATION"), "off") }

func runFederation(o federationOptions, stdin io.Reader, stdout, stderr io.Writer) error {
	dbPath, _ := filepath.Abs(o.DB)
	conn, err := openKeyed(dbPath, stdin, stderr)
	if err != nil {
		return err
	}
	defer conn.Close()
	switch o.Action {
	case "consent":
		return federationConsent(conn, o, stdin, stdout, stderr)
	case "off":
		if err := server.RevokeFederationConsent(conn); err != nil {
			return err
		}
		fmt.Fprintln(stderr, "federação desligada: o listener para de responder e não sobe até um novo paprika federation consent")
		return nil
	case "status":
		return federationStatus(conn, stdout)
	case "publish":
		if o.Handle == "" {
			return usageError{message: "uso: paprika federation publish ID_DA_BIBLIOTECA --handle NOME [--license SPDX] [--author NOME]"}
		}
		f, err := server.PublishOutside(conn, o.Library, o.Handle, o.License, o.Author)
		if err != nil {
			return federationError(o.Library, err)
		}
		fmt.Fprintf(stderr, "%q publicada fora como @%s (vale com o listener ligado: serve --federation-listen)\n", f.Name, f.Handle)
		fmt.Fprintln(stdout, f.Handle)
		return nil
	case "withdraw":
		f, err := server.WithdrawOutside(conn, o.Library)
		if err != nil {
			return federationError(o.Library, err)
		}
		fmt.Fprintf(stderr, "%q retirada: @%s responde 410 Gone a partir de agora; cópias que já saíram não são apagadas\n", f.Name, f.Handle)
		return nil
	}
	return usageError{message: "uso: paprika federation consent|off|status|publish|withdraw"}
}

func federationError(id string, err error) error {
	switch {
	case errors.Is(err, server.ErrNoWorkspace):
		return fmt.Errorf("a biblioteca %q não existe", id)
	case errors.Is(err, server.ErrNotLibrary):
		return fmt.Errorf("%q é um workspace, não uma biblioteca", id)
	case errors.Is(err, server.ErrForeignExport):
		return fmt.Errorf("a biblioteca %q veio de fora e não é publicada de novo aqui", id)
	case errors.Is(err, server.ErrNotPublished):
		return fmt.Errorf("a biblioteca %q ainda não tem versão publicada: publique antes", id)
	case errors.Is(err, server.ErrBadHandle):
		return errors.New("--handle tem de 1 a 30 letras minúsculas, dígitos ou _")
	case errors.Is(err, server.ErrHandleTaken):
		return errors.New("outra biblioteca já usa esse --handle")
	case errors.Is(err, server.ErrNotPublishedOutside):
		return fmt.Errorf("a biblioteca %q não está publicada fora", id)
	}
	return err
}

func federationConsent(conn *sql.DB, o federationOptions, stdin io.Reader, stdout, stderr io.Writer) error {
	if federationLocked() {
		return errors.New("a federação está travada desligada nesta instância (PAPRIKA_FEDERATION=off)")
	}
	fmt.Fprint(stderr, federationRisks)
	if !o.Yes {
		fmt.Fprintf(stderr, "\nPara ligar, digite %q: ", consentPhrase)
		line, err := bufio.NewReader(stdin).ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return err
		}
		if strings.ToLower(strings.TrimSpace(line)) != consentPhrase {
			return errors.New("federação não ligada: o aceite não foi digitado")
		}
	}
	by := os.Getenv("USER")
	if by == "" {
		by = "cli"
	}
	c, err := server.RecordFederationConsent(conn, "cli:"+by)
	if err != nil {
		return err
	}
	fmt.Fprintf(stderr, "federação ligada por %s em %s (texto v%d); agora: paprika serve --federation-listen 127.0.0.1:4778 com PAPRIKA_FEDERATION_URL\n",
		c.By, time.UnixMilli(c.At).UTC().Format(time.RFC3339), c.Version)
	return nil
}

func federationStatus(conn *sql.DB, stdout io.Writer) error {
	c, err := server.ReadFederationConsent(conn)
	if err != nil {
		return err
	}
	libs, err := server.ListFederatedLibraries(conn)
	if err != nil {
		return err
	}
	consent := any(nil)
	if c != nil {
		consent = jsonv.NewObject("by", c.By, "at", float64(c.At), "version", float64(c.Version), "current", c.Current())
	}
	out := jsonv.NewObject("on", c.Current() && !federationLocked(), "locked", federationLocked(), "consent", consent, "libraries", jsonv.FromGo(libs))
	_, err = fmt.Fprintln(stdout, jsonv.Stringify(out, "  "))
	return err
}

// startFederation starts the federation listener on addr (PAP-A-169). It refuses to start when federation is locked
// off, without a public URL, on an exposed bind, or (with a plain database) without a current consent. Each request
// checks the consent again, so paprika federation off takes effect at once.
func (r *serverRun) startFederation(addr string, encrypted bool) error {
	if federationLocked() {
		return errors.New("--federation-listen: a federação está travada desligada nesta instância (PAPRIKA_FEDERATION=off)")
	}
	base, err := ap.ParseBase(os.Getenv("PAPRIKA_FEDERATION_URL"))
	if err != nil {
		return fmt.Errorf("--federation-listen precisa de PAPRIKA_FEDERATION_URL, o endereço público (https://…): %w", err)
	}
	host := addr
	if h, _, err := net.SplitHostPort(addr); err == nil {
		host = h
	}
	if !isLoopback(host) && os.Getenv("PAPRIKA_BIND_INTERNAL") != "1" {
		return fmt.Errorf("--federation-listen %s: o listener escuta só no loopback; ponha um proxy reverso com TLS na frente (veja docs/en-US/federation.md)", addr)
	}
	if !encrypted {
		c, err := server.ReadFederationConsent(r.store.DB())
		if err != nil {
			return err
		}
		if !c.Current() {
			return errors.New("--federation-listen: a federação não foi ligada; leia os riscos e aceite com paprika federation consent")
		}
	}
	src := &server.FederationSource{
		DB: func() *sql.DB {
			r.keyMu.Lock()
			s := r.store
			r.keyMu.Unlock()
			if s == nil || federationLocked() {
				return nil
			}
			db := s.DB()
			if c, err := server.ReadFederationConsent(db); err != nil || !c.Current() {
				return nil
			}
			return db
		},
		Publisher: func() (ed25519.PrivateKey, []libpkg.Rotation, error) {
			key, _, err := libpkg.LoadOrCreateKey(r.dbPath + libpkg.KeySuffix)
			if err != nil {
				return nil, nil, err
			}
			rs, err := libpkg.LoadRotations(r.dbPath + libpkg.KeySuffix)
			return key, rs, err
		},
	}
	l, err := ap.Listen(addr, &ap.Handler{Base: base, Source: src, Log: logf})
	if err != nil {
		return fmt.Errorf("--federation-listen: %w", err)
	}
	r.federation = l
	logf(fmt.Sprintf("federação: listener em %s · público em %s (só rotas ActivityPub; o app e o MCP seguem locais)", l.Addr, base))
	return nil
}
