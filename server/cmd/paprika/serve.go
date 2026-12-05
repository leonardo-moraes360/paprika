package main

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"filippo.io/age"
	"github.com/spf13/cobra"

	"github.com/leonardo-moraes360/paprika/server/internal/backup"
	"github.com/leonardo-moraes360/paprika/server/internal/fonts"
	"github.com/leonardo-moraes360/paprika/server/internal/keystore"
	"github.com/leonardo-moraes360/paprika/server/internal/render"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
	"github.com/leonardo-moraes360/paprika/server/internal/team"
)

type serveOptions struct {
	DB          string
	Doc         string
	Port        int
	Host        string
	Web         string
	Team        bool
	TeamDir     string
	TeamName    string
	TeamNoRelay bool
	TeamBind    string
	ExitOnStdin bool
	TokenStdin  bool
	Insecure    bool
	Login       bool
	BackupTo    string
	BackupEvery time.Duration
}

type mcpOptions struct {
	DB       string
	Doc      string
	Port     int
	Host     string
	Web      string
	NoUI     bool
	Insecure bool
	URL      string
}

func newServeCmd(h handlers) *cobra.Command {
	var o serveOptions
	cmd := &cobra.Command{
		Use:   "serve",
		Short: "Sobe o canvas, a API HTTP, o MCP via HTTP e o sync ao vivo",
		Long: "Canvas em http://host:port, MCP Streamable HTTP em /mcp, sync ao vivo em /ws.\n" +
			"Com --team, sobe o sidecar paprika-sync e sincroniza com o time P2P (docs/en-US/team-sync.md).",
		RunE: func(cmd *cobra.Command, args []string) error {
			if err := validPort(o.Port); err != nil {
				return err
			}
			if o.BackupEvery < 0 || (o.BackupEvery > 0 && o.BackupEvery < time.Minute) {
				return usageError{message: "--backup-every precisa ser 0 (desliga) ou pelo menos 1m"}
			}
			return h.serve(o)
		},
	}
	addDBFlag(cmd, &o.DB)
	addDocFlag(cmd, &o.Doc)
	addUIFlags(cmd, &o.Port, &o.Host, &o.Web)
	cmd.Flags().BoolVar(&o.Team, "team", false, "Entra no modo time: Iroh + CRDT via sidecar paprika-sync ($PAPRIKA_SYNC ou ao lado do binário)")
	cmd.Flags().StringVar(&o.TeamDir, "team-dir", "", "Pasta da chave, do arquivo de time e do log de operações; sem ela, <db>.team/")
	cmd.Flags().StringVar(&o.TeamName, "team-name", os.Getenv("USER"), "Seu nome para o time; o padrão vem de $USER")
	cmd.Flags().BoolVar(&o.TeamNoRelay, "team-no-relay", false, "Sem relays públicos nem busca de endereço (só rede local; testes)")
	cmd.Flags().StringVar(&o.TeamBind, "team-bind", "", "Endereço UDP do endpoint Iroh (ex.: 127.0.0.1:0)")
	cmd.Flags().BoolVar(&o.ExitOnStdin, "exit-on-stdin-close", false, "Encerra (com saída limpa) quando o stdin fecha: para quem sobe o servidor como processo filho (app desktop)")
	cmd.Flags().BoolVar(&o.TokenStdin, "token-stdin", false, "Lê a credencial de acesso da primeira linha do stdin (no lugar de $PAPRIKA_TOKEN): para o app desktop")
	addInsecureFlag(cmd, &o.Insecure)
	cmd.Flags().BoolVar(&o.Login, "login", os.Getenv("PAPRIKA_LOGIN") == "1", "Experimental: exige o perfil do dono com senha (chaveiro <db>.keys); a API fica travada (423) até destravar ($PAPRIKA_LOGIN=1)")
	cmd.Flags().StringVar(&o.BackupTo, "backup-to", defaultBackupDir(), "Backup automático para uma pasta ou s3://bucket/pasta; o padrão vem de $PAPRIKA_BACKUP_TO ($PAPRIKA_BACKUP_DIR)")
	cmd.Flags().DurationVar(&o.BackupEvery, "backup-every", 24*time.Hour, "Intervalo do backup automático (0 desliga)")
	return cmd
}

func newMCPCmd(h handlers) *cobra.Command {
	var o mcpOptions
	cmd := &cobra.Command{
		Use:   "mcp",
		Short: "Serve o MCP via stdio (para agentes que só falam stdio)",
		Long:  "MCP via stdio (para agentes que só falam stdio). Sobe o canvas na porta, se livre.",
		RunE: func(cmd *cobra.Command, args []string) error {
			if err := validPort(o.Port); err != nil {
				return err
			}
			return h.mcp(o)
		},
	}
	addDBFlag(cmd, &o.DB)
	addDocFlag(cmd, &o.Doc)
	addUIFlags(cmd, &o.Port, &o.Host, &o.Web)
	cmd.Flags().BoolVar(&o.NoUI, "no-ui", false, "Não sobe o canvas HTTP")
	cmd.Flags().StringVar(&o.URL, "url", "", "Repassa o MCP ao servidor que já está rodando neste endereço (ex.: http://127.0.0.1:4777/mcp), com $PAPRIKA_AGENT_TOKEN; é o padrão quando o banco tem login (<db>.keys)")
	addInsecureFlag(cmd, &o.Insecure)
	return cmd
}

type serverRun struct {
	store    *server.Store
	shot     *server.Chrome
	teamSvc  *team.Service
	teamHTTP server.TeamRoutes
	http     *server.RunningServer
	host     string
	port     int
	web      string
	token    string
	login    *server.LoginOptions
	backup   *backup.Schedule
}

func (r *serverRun) startUI() error {
	var err error
	web := webRoot(r.web)
	opts := server.HTTPOptions{Host: r.host, Port: r.port, WebRoot: web, Log: logf, Shot: r.shot, Team: r.teamHTTP, AccessToken: r.token, Login: r.login}
	if r.backup != nil {
		opts.Backup = r.backup
	}
	r.http, err = server.StartHTTP(r.store, opts)
	if err != nil {
		return err
	}
	logf(accessLine(r.token, r.host, r.teamHTTP != nil))
	if r.login != nil {
		logf(loginLine(r.login.KeysPath))
	}
	served := web
	if served == "" {
		served = "nenhum app construído"
	}
	logf(fmt.Sprintf("canvas: %s (%s)  ·  MCP HTTP: %s/mcp", r.http.URL, served, r.http.URL))
	return nil
}

const shutdownGrace = 5 * time.Second

func (r *serverRun) shutdown() {
	if r.http != nil {
		ctx, cancel := context.WithTimeout(context.Background(), shutdownGrace)
		if err := r.http.Shutdown(ctx); err != nil {
			logf("encerramento: requisições ainda abertas após " + shutdownGrace.String() + "; fechadas à força")
		}
		cancel()
	}
	if r.teamSvc != nil {
		r.teamSvc.Close()
	}
	r.shot.Close()
	r.store.Close()
}

func openRun(db, doc, host, web string, port int) (*serverRun, string, error) {
	dbPath, _ := filepath.Abs(db)
	store, err := server.OpenStore(dbPath, server.OpenOptions{DocID: doc, Log: logf})
	if err != nil {
		return nil, dbPath, err
	}
	store.OnError(func(e error) { logf(e.Error()) })
	logf(fmt.Sprintf("banco: %s · documento %q (%s)", dbPath, store.Doc().Str("name"), store.DocID()))
	shot := &server.Chrome{Fonts: server.NewWebFonts(filepath.Join(filepath.Dir(dbPath), "font-cache")), Shapes: fonts.FromEnv(filepath.Dir(dbPath)), Log: logf}
	if bin, err := render.FindBinary(); err == nil {
		shot.Render = render.New(bin)
		shot.Render.Stderr = os.Stderr
		shot.Render.FontData = shot.FontData
	}
	return &serverRun{store: store, shot: shot, host: host, port: port, web: web}, dbPath, nil
}

func runServe(o serveOptions) error {
	var stdin io.Reader = os.Stdin
	token, err := envToken()
	if err != nil {
		return err
	}
	if o.TokenStdin {
		buffered := bufio.NewReader(os.Stdin)
		if token, err = readTokenLine(buffered); err != nil {
			return err
		}
		stdin = buffered
	}
	if err := checkExposure(o.Host, token, o.Insecure); err != nil {
		return err
	}
	r, dbPath, err := openRun(o.DB, o.Doc, o.Host, o.Web, o.Port)
	if err != nil {
		return err
	}
	r.token = token
	if o.Login {
		r.login = &server.LoginOptions{KeysPath: dbPath + ".keys", OnUnlock: func(v server.Vault) { r.unlocked(v, dbPath) }}
	}
	if o.Team {
		dir := o.TeamDir
		if dir == "" {
			dir = strings.TrimSuffix(dbPath, filepath.Ext(dbPath)) + ".team"
		}
		topts := team.Options{DataDir: dir, Name: o.TeamName, NoRelay: o.TeamNoRelay, Bind: o.TeamBind, Stderr: os.Stderr}
		if r.login != nil {
			keys := &teamKeys{dir: dir, log: logf}
			topts.Keys = keys.source()
			svc := team.NewDeferred(r.store, topts, logf)
			r.login.OnUnlock = func(v server.Vault) {
				r.unlocked(v, dbPath)
				keys.begin(svc, v)
			}
			r.teamSvc = svc
			logf("time: sobe quando o dono destravar (a chave do membro fica no chaveiro)")
		} else {
			r.teamSvc, err = team.New(context.Background(), r.store, topts, logf)
			if err != nil {
				r.store.Close()
				return fmt.Errorf("time: %w", err)
			}
			logf(fmt.Sprintf("time: chave %s · dados em %s", r.teamSvc.Sidecar().ID, dir))
		}
		r.teamHTTP = r.teamSvc
	}
	if err := r.scheduleBackup(o, dbPath); err != nil {
		r.shutdown()
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if r.backup != nil {
		go r.backup.Run(ctx)
	}
	if o.ExitOnStdin {
		signal.Ignore(syscall.SIGPIPE)
		go stopOnEOF(stdin, stop)
	}
	go server.WatchMemory(ctx, server.ApplyMemoryLimit(logf), logf)
	if err := r.startUI(); err != nil {
		return err
	}
	<-ctx.Done()
	stop()
	logf("encerrando…")
	r.shutdown()
	logf("encerrado")
	return nil
}

func (r *serverRun) unlocked(v server.Vault, dbPath string) {
	ensureBackupKey(v, dbPath)
	if r.backup != nil {
		r.backup.Wake()
	}
}

func (r *serverRun) scheduleBackup(o serveOptions, dbPath string) error {
	if o.BackupTo == "" || o.BackupEvery == 0 {
		return nil
	}
	dest, err := backup.ParseDestination(o.BackupTo, backup.S3ConfigFromEnv())
	if err != nil {
		return fmt.Errorf("backup: %w", err)
	}
	teamDir := o.TeamDir
	if teamDir == "" {
		teamDir = backup.TeamDir(dbPath)
	}
	r.backup = &backup.Schedule{
		Destination: dest,
		Every:       o.BackupEvery,
		Retention:   backup.DefaultRetention,
		Source:      backup.Source{DB: dbPath, Keys: dbPath + ".keys", TeamDir: teamDir, Version: server.Version},
		Recipient: func() (*age.HybridRecipient, error) {
			if o.Login && !keystore.Exists(dbPath+".keys") {
				return nil, fmt.Errorf("%w: o Paprika ainda não tem dono; o primeiro backup sai depois da primeira configuração", backup.ErrNotReady)
			}
			return backupRecipient(dbPath, backup.KeyPath(dbPath))
		},
		Log: logf,
	}
	logf(fmt.Sprintf("backup: automático para %s a cada %s", dest, o.BackupEvery))
	return nil
}

func stopOnEOF(r io.Reader, stop func()) {
	_, _ = io.Copy(io.Discard, r)
	stop()
}

func mcpProxyURL(o mcpOptions) (string, error) {
	if o.URL != "" {
		return o.URL, nil
	}
	dbPath, _ := filepath.Abs(o.DB)
	if _, err := os.Stat(dbPath + ".keys"); err != nil {
		return "", nil
	}
	return fmt.Sprintf("http://127.0.0.1:%d/mcp", o.Port), nil
}

func runMCPProxy(url string, stdin io.Reader, stdout io.Writer) error {
	token := strings.TrimSpace(os.Getenv("PAPRIKA_AGENT_TOKEN"))
	if token == "" {
		token, _ = envToken()
	}
	if token == "" {
		return fmt.Errorf("este Paprika tem login: crie um token para o agente (Configurações › Agentes, ou POST /api/auth/agents) e defina PAPRIKA_AGENT_TOKEN; o MCP vai para %s", url)
	}
	logf("mcp: repassando o stdio para " + url)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	return server.StdioProxy{URL: url, Token: token}.Serve(ctx, stdin, stdout)
}

func runMCP(o mcpOptions) error {
	url, err := mcpProxyURL(o)
	if err != nil {
		return err
	}
	if url != "" {
		return runMCPProxy(url, os.Stdin, os.Stdout)
	}
	token, err := envToken()
	if err != nil {
		return err
	}
	if !o.NoUI {
		if err := checkExposure(o.Host, token, o.Insecure); err != nil {
			return err
		}
	}
	r, _, err := openRun(o.DB, o.Doc, o.Host, o.Web, o.Port)
	if err != nil {
		return err
	}
	r.token = token
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if !o.NoUI {
		if err := r.startUI(); err != nil {
			if strings.Contains(err.Error(), "address already in use") {
				logf(fmt.Sprintf("porta %d ocupada; seguindo sem canvas (o banco continua sincronizado)", o.Port))
			} else {
				logf("canvas indisponível: " + err.Error())
			}
		}
	}
	done := make(chan error, 1)
	go func() {
		done <- server.ServeStdio(ctx, server.NewMCP(r.store, "agent:stdio", r.shot), os.Stdin, os.Stdout)
	}()
	select {
	case err = <-done:
	case <-ctx.Done():
	}
	r.shutdown()
	return err
}

func addInsecureFlag(cmd *cobra.Command, insecure *bool) {
	cmd.Flags().BoolVar(insecure, "insecure-no-auth", false, "Aceita --host fora do loopback sem credencial de acesso (qualquer um na rede abre e altera os dados)")
}

func isLoopback(host string) bool {
	return host == "127.0.0.1" || host == "localhost" || host == "::1"
}

func envToken() (string, error) {
	token := strings.TrimSpace(os.Getenv("PAPRIKA_TOKEN"))
	legacy := strings.TrimSpace(os.Getenv("PAPRIKA_MCP_TOKEN"))
	if token != "" && legacy != "" && token != legacy {
		return "", fmt.Errorf("PAPRIKA_TOKEN e PAPRIKA_MCP_TOKEN têm valores diferentes; defina só PAPRIKA_TOKEN")
	}
	if token == "" {
		token = legacy
	}
	return token, nil
}

func readTokenLine(r *bufio.Reader) (string, error) {
	line, err := r.ReadString('\n')
	token := strings.TrimSpace(line)
	if token == "" {
		if err == nil {
			err = io.ErrUnexpectedEOF
		}
		return "", fmt.Errorf("--token-stdin: a primeira linha do stdin deve ter a credencial: %w", err)
	}
	return token, nil
}

func checkExposure(host, token string, insecure bool) error {
	if token != "" || insecure || isLoopback(host) || os.Getenv("PAPRIKA_BIND_INTERNAL") == "1" {
		return nil
	}
	return fmt.Errorf("--host %s expõe o Paprika fora do loopback sem credencial: defina PAPRIKA_TOKEN (ou use --insecure-no-auth, que deixa qualquer um na rede abrir e alterar os dados)", host)
}

func loginLine(keys string) string {
	if _, err := os.Stat(keys); err == nil {
		return "login: ligado (experimental) · travado até o dono entrar com a senha · chaveiro " + keys
	}
	return "login: ligado (experimental) · sem perfil: abra o canvas neste computador para a primeira configuração · chaveiro " + keys
}

func accessLine(token, host string, team bool) string {
	if token != "" {
		return "acesso: credencial exigida em /api, /ws, /mcp e no app (Authorization: Bearer, ou abra o app uma vez com ?token=)"
	}
	if team || !isLoopback(host) {
		return "AVISO: sem credencial de acesso; defina PAPRIKA_TOKEN para exigir Authorization: Bearer em /api, /ws e /mcp"
	}
	return "acesso: sem credencial (só localhost); defina PAPRIKA_TOKEN para exigir uma"
}
