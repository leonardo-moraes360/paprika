package main

import (
	"bufio"
	"context"
	"crypto/ed25519"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/leonardo-moraes360/paprika/server/internal/explore"
	"github.com/leonardo-moraes360/paprika/server/internal/federation/ap"
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
	"github.com/leonardo-moraes360/paprika/server/internal/team"
)

// exploreRisks is the consent text for Explore, version server.ExploreConsentVersion (ADR 0020 section 7).
const exploreRisks = `Explorar (Comunidade): o que você liga

- Enquanto o serve roda, este Paprika entra num tópico público de gossip (Iroh) para descobrir bibliotecas
  de outras pessoas. Os pares diretos veem o id do nó do Explorar (diferente do id do time) e o seu
  endereço IP; um relay esconde o IP.
- As bibliotecas que você anunciar (paprika explore publish) vão para o tópico: nome, descrição, tags,
  licença, número de componentes e a sua chave de publicador. O pacote fica disponível para quem tiver o
  ticket Iroh enquanto o serve roda. Anunciar é um ato por biblioteca.
- O que chega de fora é não confiável: entradas sem assinatura válida são descartadas, mas o conteúdo pode
  trazer instruções para agentes e licenças diferentes. Não existe remoção central.
- Retirar (paprika explore withdraw) para de anunciar; entradas que já saíram expiram em até 7 dias.
- Para desligar: paprika explore off (o nó sai do tópico em segundos) ou PAPRIKA_EXPLORE=off.
`

type exploreOptions struct {
	DB      string
	Action  string
	Library string
	Tags    []string
	License string
	Yes     bool
}

func newExploreCmd(h handlers) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "explore",
		Short: "Liga, desliga e anuncia bibliotecas no Explorar (Comunidade, gossip P2P, opt-in)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return usageError{message: "uso: paprika explore consent|off|status|publish|withdraw|list (veja paprika explore --help)"}
		},
	}
	sub := func(use, short, long string, nargs int, extra func(*cobra.Command, *exploreOptions)) *cobra.Command {
		var o exploreOptions
		c := &cobra.Command{
			Use:   use,
			Short: short,
			Long:  long,
			Args: func(cmd *cobra.Command, args []string) error {
				if len(args) != nargs {
					return usageError{message: "uso: paprika explore " + use}
				}
				return nil
			},
			RunE: func(cmd *cobra.Command, args []string) error {
				o.Action = strings.Fields(use)[0]
				if nargs == 1 {
					o.Library = args[0]
				}
				return h.explore(o)
			},
		}
		addDBFlag(c, &o.DB)
		if extra != nil {
			extra(c, &o)
		}
		return c
	}
	cmd.AddCommand(
		sub("consent", "Mostra os riscos e liga o Explorar depois do seu aceite",
			"Mostra o que o Explorar expõe e pede que você digite \""+consentPhrase+"\". O aceite fica registrado no\n"+
				"banco (quem, quando e a versão do texto); com ele, o serve entra no tópico sozinho.", 0,
			func(c *cobra.Command, o *exploreOptions) {
				c.Flags().BoolVar(&o.Yes, "i-understand-the-risks", false, "Aceita sem perguntar (para scripts); o texto dos riscos ainda é mostrado")
			}),
		sub("off", "Desliga o Explorar (apaga o aceite)", "Desliga o Explorar: o serve sai do tópico em segundos e não volta até um novo aceite.", 0, nil),
		sub("status", "Mostra o aceite, as bibliotecas anunciadas e quantas entradas este Paprika conhece", "", 0, nil),
		sub("publish ID_DA_BIBLIOTECA", "Anuncia uma biblioteca local no Explorar",
			"Anuncia no tópico a versão mais nova de uma biblioteca local já publicada: uma entrada assinada com a\n"+
				"sua chave de publicador e o pacote servido por ticket Iroh. O serve anuncia de novo a cada 24 horas\n"+
				"e a cada versão nova.", 1,
			func(c *cobra.Command, o *exploreOptions) {
				c.Flags().StringSliceVar(&o.Tags, "tags", nil, "Até 8 tags (letras minúsculas, dígitos ou -), separadas por vírgula")
				c.Flags().StringVar(&o.License, "license", "", "Licença em expressão SPDX (ex.: MIT); sem ela, vale a da federação, se houver")
			}),
		sub("withdraw ID_DA_BIBLIOTECA", "Para de anunciar uma biblioteca (as entradas expiram em 7 dias)", "", 1, nil),
		sub("list", "Lista as bibliotecas que este Paprika ouviu no tópico", "", 0, nil),
	)
	return cmd
}

func exploreLocked() bool { return strings.EqualFold(os.Getenv("PAPRIKA_EXPLORE"), "off") }

func runExplore(o exploreOptions, stdin io.Reader, stdout, stderr io.Writer) error {
	dbPath, _ := filepath.Abs(o.DB)
	conn, err := openKeyed(dbPath, stdin, stderr)
	if err != nil {
		return err
	}
	defer conn.Close()
	switch o.Action {
	case "consent":
		return exploreConsent(conn, o, stdin, stderr)
	case "off":
		if err := server.RevokeExploreConsent(conn); err != nil {
			return err
		}
		fmt.Fprintln(stderr, "Explorar desligado: o serve sai do tópico e não volta até um novo paprika explore consent")
		return nil
	case "status":
		c, err := server.ReadExploreConsent(conn)
		if err != nil {
			return err
		}
		pubs, err := server.ListExplorePublished(conn)
		if err != nil {
			return err
		}
		entries, err := server.ListExploreEntries(conn, time.Now())
		if err != nil {
			return err
		}
		consent := any(nil)
		if c != nil {
			consent = jsonv.NewObject("by", c.By, "at", float64(c.At), "version", float64(c.Version), "current", c.Current())
		}
		out := jsonv.NewObject("on", c.Current() && !exploreLocked(), "locked", exploreLocked(), "consent", consent,
			"published", jsonv.FromGo(pubs), "entries", float64(len(entries)))
		_, err = fmt.Fprintln(stdout, jsonv.Stringify(out, "  "))
		return err
	case "list":
		entries, err := server.ListExploreEntries(conn, time.Now())
		if err != nil {
			return err
		}
		_, err = fmt.Fprintln(stdout, jsonv.Stringify(jsonv.FromGo(entries), "  "))
		return err
	case "publish":
		if err := server.PublishToExplore(conn, o.Library, o.Tags, o.License); err != nil {
			if errors.Is(err, server.ErrBadExploreTag) {
				return errors.New("--tags: cada tag tem de 1 a 32 letras minúsculas, dígitos ou -")
			}
			return federationError(o.Library, err)
		}
		fmt.Fprintf(stderr, "%s anunciada no Explorar (sai com o serve ligado e o aceite em dia; de novo a cada 24 horas)\n", o.Library)
		return nil
	case "withdraw":
		if err := server.WithdrawFromExplore(conn, o.Library); err != nil {
			if errors.Is(err, server.ErrNotInExplore) {
				return fmt.Errorf("a biblioteca %q não está anunciada no Explorar", o.Library)
			}
			return err
		}
		fmt.Fprintf(stderr, "%s não é mais anunciada; as entradas que já saíram expiram em até 7 dias\n", o.Library)
		return nil
	}
	return usageError{message: "uso: paprika explore consent|off|status|publish|withdraw|list"}
}

func exploreConsent(conn *sql.DB, o exploreOptions, stdin io.Reader, stderr io.Writer) error {
	if exploreLocked() {
		return errors.New("o Explorar está travado desligado nesta instância (PAPRIKA_EXPLORE=off)")
	}
	fmt.Fprint(stderr, exploreRisks)
	if !o.Yes {
		fmt.Fprintf(stderr, "\nPara ligar, digite %q: ", consentPhrase)
		line, err := bufio.NewReader(stdin).ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return err
		}
		if strings.ToLower(strings.TrimSpace(line)) != consentPhrase {
			return errors.New("o Explorar não foi ligado: o aceite não foi digitado")
		}
	}
	by := os.Getenv("USER")
	if by == "" {
		by = "cli"
	}
	c, err := server.RecordExploreConsent(conn, "cli:"+by)
	if err != nil {
		return err
	}
	fmt.Fprintf(stderr, "Explorar ligado por %s em %s (texto v%d); o serve entra no tópico sozinho\n",
		c.By, time.UnixMilli(c.At).UTC().Format(time.RFC3339), c.Version)
	return nil
}

// startExplore runs Explore beside the server: idle until a current consent, then on the gossip topic through a
// paprika-sync sidecar in Explore mode. PAPRIKA_EXPLORE_BOOTSTRAP lists the nodes to join through (endpoint ids or
// addresses as JSON, separated by spaces).
func (r *serverRun) startExplore() {
	if exploreLocked() {
		return
	}
	src := r.federationSource()
	var base string
	if raw := os.Getenv("PAPRIKA_FEDERATION_URL"); raw != "" && r.federation != nil {
		if u, err := ap.ParseBase(raw); err == nil {
			base = u.String()
		}
	}
	svc := &explore.Service{
		DB: func() *sql.DB {
			r.keyMu.Lock()
			s := r.store
			r.keyMu.Unlock()
			if s == nil {
				return nil
			}
			return s.DB()
		},
		Locked:    exploreLocked,
		Publisher: func() (ed25519.PrivateKey, []libpkg.Rotation, error) { return src.Publisher() },
		Actor: func(id string) string {
			if base == "" {
				return ""
			}
			for _, f := range mustFederated(r) {
				if f.LibraryID == id && f.WithdrawnAt == 0 {
					return base + "/fed/libraries/" + f.Handle
				}
			}
			return ""
		},
		Sidecar: team.Options{
			DataDir:   strings.TrimSuffix(r.dbPath, filepath.Ext(r.dbPath)) + ".explore",
			NoRelay:   os.Getenv("PAPRIKA_EXPLORE_NO_RELAY") == "1",
			Bind:      os.Getenv("PAPRIKA_EXPLORE_BIND"),
			Bootstrap: strings.Fields(os.Getenv("PAPRIKA_EXPLORE_BOOTSTRAP")),
			Stderr:    os.Stderr,
		},
		Log: logf,
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	r.exploreStop = func() {
		cancel()
		select {
		case <-done:
		case <-time.After(shutdownGrace + time.Second):
		}
	}
	go func() {
		defer close(done)
		svc.Run(ctx)
	}()
}

func mustFederated(r *serverRun) []server.FederatedLibrary {
	r.keyMu.Lock()
	s := r.store
	r.keyMu.Unlock()
	if s == nil {
		return nil
	}
	libs, _ := server.ListFederatedLibraries(s.DB())
	return libs
}
