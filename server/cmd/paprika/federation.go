package main

import (
	"bufio"
	"context"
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
- A caixa de entrada (inbox) aceita atividades assinadas de qualquer servidor: pedidos para seguir, novas
  versões das bibliotecas que você segue. Bloqueie domínios ou atores com paprika federation block.
- Seguir uma biblioteca de fora faz este Paprika buscar documentos e pacotes naquele servidor, que vê o
  seu endereço (público ou IP). Só https e só endereços públicos são buscados.
- Conteúdo de fora é não confiável: pode trazer instruções para agentes e licenças diferentes. Bibliotecas
  que chegam de fora ficam só leitura e só aceitam versões assinadas pela mesma chave.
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
	Kind    string
}

func newFederationCmd(h handlers) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "federation",
		Short: "Liga, desliga e publica bibliotecas na federação ActivityPub (F2P, opt-in)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return usageError{message: "uso: paprika federation consent|off|status|publish|withdraw|follow|unfollow|poll|block|unblock (veja paprika federation --help)"}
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
				switch nargs {
				case 1:
					o.Library = args[0]
				case 2:
					o.Kind, o.Library = args[0], args[1]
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
		sub("follow @HANDLE@SERVIDOR", "Segue uma biblioteca publicada em outro servidor",
			"Acha o ator pelo WebFinger, traz a versão mais nova pelo outbox (só leitura, checada pela assinatura)\n"+
				"e passa a receber as próximas: por Follow, quando serve --federation-listen está ligado com endereço\n"+
				"público, ou lendo o outbox a cada 30 minutos enquanto serve roda, sem endereço público.", 1, nil),
		sub("unfollow @HANDLE@SERVIDOR", "Deixa de seguir (a biblioteca fica, só leitura)", "", 1, nil),
		sub("poll", "Lê agora o outbox de todas as bibliotecas seguidas", "", 0, nil),
		sub("block domain|actor VALOR", "Bloqueia um domínio (e subdomínios) ou um ator",
			"Recusa as atividades do domínio ou do ator, tira eles dos seguidores das suas bibliotecas e para de\n"+
				"seguir o que eles publicam.", 2, nil),
		sub("unblock domain|actor VALOR", "Desfaz um bloqueio", "", 2, nil),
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
	case "follow", "unfollow", "poll":
		return federationFollow(conn, o, stdout, stderr)
	case "block", "unblock":
		var err error
		if o.Action == "block" {
			err = server.Block(conn, o.Kind, o.Library)
		} else {
			err = server.Unblock(conn, o.Kind, o.Library)
		}
		if err != nil {
			return err
		}
		fmt.Fprintf(stderr, "%s: %s %s\n", map[string]string{"block": "bloqueado", "unblock": "desbloqueado"}[o.Action], o.Kind, o.Library)
		return nil
	}
	return usageError{message: "uso: paprika federation consent|off|status|publish|withdraw|follow|unfollow|poll|block|unblock"}
}

// federationFollow follows, unfollows or reads the outboxes now, from the command line. It needs a current consent.
func federationFollow(conn *sql.DB, o federationOptions, stdout, stderr io.Writer) error {
	if federationLocked() {
		return errors.New("a federação está travada desligada nesta instância (PAPRIKA_FEDERATION=off)")
	}
	if c, err := server.ReadFederationConsent(conn); err != nil {
		return err
	} else if !c.Current() {
		return errors.New("a federação não foi ligada; leia os riscos e aceite com paprika federation consent")
	}
	if o.Action == "unfollow" {
		if err := server.UnfollowLibrary(conn, o.Library); err != nil {
			return err
		}
		fmt.Fprintf(stderr, "deixou de seguir %s; a biblioteca fica aqui, só leitura (o Undo sai com serve)\n", o.Library)
		return nil
	}
	src := &server.FederationSource{DB: func() *sql.DB { return conn }}
	var h *ap.Handler
	if raw := os.Getenv("PAPRIKA_FEDERATION_URL"); raw != "" {
		base, err := ap.ParseBase(raw)
		if err != nil {
			return fmt.Errorf("PAPRIKA_FEDERATION_URL: %w", err)
		}
		h = &ap.Handler{Base: base, Source: src}
	}
	fed, err := newFederation(src, h)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	if o.Action == "poll" {
		libs, err := server.ListFollowing(conn)
		if err != nil {
			return err
		}
		total := 0
		for _, l := range libs {
			if l.State == "unfollow" || l.WithdrawnAt != 0 {
				continue
			}
			n, err := fed.Poll(ctx, conn, l.Actor)
			if err != nil {
				fmt.Fprintf(stderr, "%s: %v\n", l.Acct, err)
			}
			total += n
		}
		fmt.Fprintf(stderr, "%d versão(ões) nova(s)\n", total)
		return nil
	}
	l, n, err := fed.FollowLibrary(ctx, conn, o.Library)
	if err != nil {
		return err
	}
	how := "lendo o outbox a cada 30 minutos enquanto serve roda"
	if h != nil {
		how = "por Follow, quando serve --federation-listen estiver ligado"
	}
	fmt.Fprintf(stderr, "seguindo %s (%d versão(ões) trazida(s)); as próximas chegam %s\n", l.Acct, n, how)
	fmt.Fprintln(stdout, l.LibraryID)
	return nil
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
	following, err := server.ListFollowing(conn)
	if err != nil {
		return err
	}
	blocks, err := server.ListBlocks(conn)
	if err != nil {
		return err
	}
	queued, err := server.QueuedDeliveries(conn)
	if err != nil {
		return err
	}
	out := jsonv.NewObject("on", c.Current() && !federationLocked(), "locked", federationLocked(), "consent", consent,
		"libraries", jsonv.FromGo(libs), "following", jsonv.FromGo(following), "blocks", jsonv.FromGo(blocks), "queuedDeliveries", float64(queued))
	_, err = fmt.Fprintln(stdout, jsonv.Stringify(out, "  "))
	return err
}

// startFederation starts the federation listener on addr (PAP-A-169). It refuses to start when federation is locked
// off, without a public URL or on an exposed bind. Without a current consent it starts but answers nothing: each request
// checks the consent, so turning federation on in the app (PAP-A-173) or off takes effect at once, without a restart.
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
			logf("federação: o listener sobe, mas não responde até alguém ligar a federação (app: Configurações > Comunidade; CLI: paprika federation consent)")
		}
	}
	src := r.federationSource()
	h := &ap.Handler{Base: base, Source: src, Log: logf}
	fed, err := newFederation(src, h)
	if err != nil {
		return err
	}
	h.Inbox = fed
	l, err := ap.Listen(addr, h)
	if err != nil {
		return fmt.Errorf("--federation-listen: %w", err)
	}
	r.federation = l
	r.startFederationWorker(fed)
	logf(fmt.Sprintf("federação: listener em %s · público em %s (só rotas ActivityPub; o app e o MCP seguem locais)", l.Addr, base))
	return nil
}

// federationSource reads the open store; it answers as locked while the database is locked, federation is locked off
// or the consent is not current, so paprika federation off stops everything at once.
func (r *serverRun) federationSource() *server.FederationSource {
	return &server.FederationSource{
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
}

// newFederation builds the side that talks to other servers. h is nil without a public address.
func newFederation(src *server.FederationSource, h *ap.Handler) (*server.Federation, error) {
	allow, err := ap.ParseAllow(os.Getenv("PAPRIKA_FEDERATION_ALLOW_PRIVATE"))
	if err != nil {
		return nil, fmt.Errorf("PAPRIKA_FEDERATION_ALLOW_PRIVATE: %w", err)
	}
	return &server.Federation{
		Source: src,
		AP:     h,
		Client: &ap.Client{HTTP: ap.NewHTTPClient(allow, nil), UserAgent: "Paprika/" + server.Version + " (+https://paprikaspice.org)"},
		Log:    logf,
	}, nil
}

// startFederationWorker runs the delivery queue and the outbox reads until shutdown.
func (r *serverRun) startFederationWorker(fed *server.Federation) {
	if r.federationStop != nil {
		return
	}
	r.keyMu.Lock()
	r.fed = fed
	r.keyMu.Unlock()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	// Stopping waits for the tick in progress: a query still running when the store closes keeps its connection open,
	// and the database is left with its WAL (TestServeExitsCleanlyWhenParentPipesClose).
	r.federationStop = func() {
		cancel()
		select {
		case <-done:
		case <-time.After(shutdownGrace + time.Second):
		}
	}
	go func() {
		defer close(done)
		fed.Run(ctx)
	}()
}

// startFollowWorker reads the outboxes of the libraries followed from here when the listener is off: without a public
// address there is no inbox, so new versions come by reading. It does nothing until a consent is current.
func (r *serverRun) startFollowWorker() error {
	if federationLocked() {
		return nil
	}
	fed, err := newFederation(r.federationSource(), nil)
	if err != nil {
		return err
	}
	r.startFederationWorker(fed)
	return nil
}

// outside gives the MCP tools for libraries from outside what they need from this run. A feature locked off by its
// environment variable gets no hook, so its tools answer that it is off; consent is checked by the store on each call.
func (r *serverRun) outside() server.Outside {
	o := server.Outside{ExploreLocked: exploreLocked(), FederationLocked: federationLocked()}
	o.Status = func() server.RuntimeStatus {
		r.keyMu.Lock()
		l, svc := r.federation, r.explore
		r.keyMu.Unlock()
		var st server.RuntimeStatus
		if l != nil {
			st.Listening = l.Addr
			if u, err := ap.ParseBase(os.Getenv("PAPRIKA_FEDERATION_URL")); err == nil {
				st.PublicURL = u.String()
			}
		}
		if svc != nil {
			st.ExploreRunning, st.Neighbors = svc.Running(), svc.Neighbors()
		}
		return st
	}
	if !federationLocked() {
		o.Poll = func(ctx context.Context, actor string) (int, error) {
			r.keyMu.Lock()
			fed, s := r.fed, r.store
			r.keyMu.Unlock()
			if fed == nil || s == nil {
				return 0, errors.New("a federação não está rodando neste servidor")
			}
			return fed.Poll(ctx, s.DB(), actor)
		}
		o.Follow = func(ctx context.Context, acct string) (server.FollowedLibrary, int, error) {
			r.keyMu.Lock()
			fed, s := r.fed, r.store
			r.keyMu.Unlock()
			if fed == nil || s == nil {
				return server.FollowedLibrary{}, 0, errors.New("a federação não está rodando neste servidor")
			}
			return fed.FollowLibrary(ctx, s.DB(), acct)
		}
	}
	if !exploreLocked() {
		o.FetchExplore = func(ctx context.Context, ticket, path string, max int64) error {
			r.keyMu.Lock()
			svc := r.explore
			r.keyMu.Unlock()
			if svc == nil {
				return errors.New("o Explorar não está rodando neste servidor")
			}
			return svc.Fetch(ctx, ticket, path, max)
		}
	}
	return o
}
