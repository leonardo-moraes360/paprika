package main

import (
	"crypto/ed25519"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/spf13/cobra"

	"github.com/leonardo-moraes360/paprika/server/internal/keystore"
	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
	"github.com/leonardo-moraes360/paprika/server/internal/sqlitedriver"
)

type libExportOptions struct {
	DB      string
	Library string
	Version int64
	Out     string
	License string
	Author  string
	Key     string
}

type libImportOptions struct {
	DB           string
	File         string
	AcceptNewKey bool
}

type libRotateOptions struct {
	DB  string
	Key string
}

func newLibCmd(h handlers) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "lib",
		Short: "Exporta e importa bibliotecas como pacote assinado (" + libpkg.Ext + ")",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return usageError{message: "uso: paprika lib export|import (veja paprika lib --help)"}
		},
	}
	cmd.AddCommand(newLibExportCmd(h), newLibImportCmd(h), newLibRotateCmd(h))
	return cmd
}

func newLibExportCmd(h handlers) *cobra.Command {
	var o libExportOptions
	cmd := &cobra.Command{
		Use:   "export ID_DA_BIBLIOTECA",
		Short: "Exporta uma versão publicada como pacote assinado",
		Long: "Exporta uma versão publicada da biblioteca (a mais recente, sem --version) como pacote " + libpkg.Format + ":\n" +
			"um zip com o manifesto, a assinatura ed25519 do publicador e o snapshot da versão.\n" +
			"Na primeira vez cria a chave de publicador em <db>" + libpkg.KeySuffix + " (0600); com login ela fica no\n" +
			"chaveiro e o comando pede a senha. Quem importar seus pacotes reconhece você por ela, e todo backup a leva.",
		Args: func(cmd *cobra.Command, args []string) error {
			if len(args) != 1 {
				return usageError{message: "uso: paprika lib export ID_DA_BIBLIOTECA [-o ARQUIVO" + libpkg.Ext + "] [--version N] [--license SPDX] [--author NOME]"}
			}
			return nil
		},
		RunE: func(cmd *cobra.Command, args []string) error {
			o.Library = args[0]
			if o.Version < 0 {
				return usageError{message: "--version não pode ser negativa"}
			}
			return h.libExport(o)
		},
	}
	addDBFlag(cmd, &o.DB)
	cmd.Flags().Int64Var(&o.Version, "version", 0, "Versão publicada; sem ela, a mais recente")
	cmd.Flags().StringVarP(&o.Out, "out", "o", "", "Arquivo de saída; sem ele, <id>-v<versão>"+libpkg.Ext)
	cmd.Flags().StringVar(&o.License, "license", "", "Licença em expressão SPDX (ex.: MIT, CC-BY-4.0)")
	cmd.Flags().StringVar(&o.Author, "author", "", "Nome do autor, como aparece para quem importa")
	cmd.Flags().StringVar(&o.Key, "key", "", "Chave de publicador (ed25519, PEM); sem ela, <db>"+libpkg.KeySuffix)
	return cmd
}

func newLibImportCmd(h handlers) *cobra.Command {
	var o libImportOptions
	cmd := &cobra.Command{
		Use:   "import ARQUIVO" + libpkg.Ext,
		Short: "Importa um pacote de biblioteca depois de conferir a assinatura",
		Long: "Importa um pacote " + libpkg.Format + ": confere a assinatura do publicador e o hash de cada parte,\n" +
			"recusa conteúdo que buscaria algo fora do documento (imagens em outro servidor, SVG, url() em CSS)\n" +
			"e só então cria a biblioteca, só leitura, com a versão que o pacote traz. Um pacote de uma biblioteca\n" +
			"que já veio de fora acrescenta a versão nova quando é assinado pela mesma chave (ou por uma chave\n" +
			"para a qual ela passou o posto, numa rotação assinada); outra chave só com --accept-new-key.\n" +
			"Uma biblioteca local nunca é substituída.",
		Args: func(cmd *cobra.Command, args []string) error {
			if len(args) != 1 {
				return usageError{message: "uso: paprika lib import ARQUIVO" + libpkg.Ext + " [--db paprika.db]"}
			}
			return nil
		},
		RunE: func(cmd *cobra.Command, args []string) error {
			o.File = args[0]
			return h.libImport(o)
		},
	}
	addDBFlag(cmd, &o.DB)
	cmd.Flags().BoolVar(&o.AcceptNewKey, "accept-new-key", false, "Aceita uma versão assinada por outra chave, sem rotação da chave anterior (confira com o publicador antes)")
	return cmd
}

func newLibRotateCmd(h handlers) *cobra.Command {
	var o libRotateOptions
	cmd := &cobra.Command{
		Use:   "rotate-key",
		Short: "Troca a chave de publicador, com a antiga assinando a passagem",
		Long: "Cria uma chave de publicador nova; a antiga assina a passagem para ela e fica em <chave>" + libpkg.PrevSuffix + ".\n" +
			"A cadeia de rotações fica em <chave>" + libpkg.RotationsSuffix + " e vai em todo pacote exportado depois,\n" +
			"então quem já importou suas bibliotecas aceita as versões novas sem perguntar.",
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return h.libRotate(o)
		},
	}
	addDBFlag(cmd, &o.DB)
	cmd.Flags().StringVar(&o.Key, "key", "", "Chave de publicador (ed25519, PEM); sem ela, <db>"+libpkg.KeySuffix)
	return cmd
}

func publisherKeyPath(db, key string) string {
	if key != "" {
		return key
	}
	dbPath, _ := filepath.Abs(db)
	return dbPath + libpkg.KeySuffix
}

var errRotateWithLogin = errors.New("com login a chave de publicador fica no chaveiro, que só o servidor grava; a troca de chave com login ainda não existe (PAP-A-212). Para trocar uma chave em arquivo, passe --key")

func runLibRotate(o libRotateOptions, stdout, stderr io.Writer) error {
	if o.Key == "" && hasLogin(o.DB) {
		return errRotateWithLogin
	}
	keyPath := publisherKeyPath(o.DB, o.Key)
	old, next, err := libpkg.RotateKey(keyPath)
	if err != nil {
		return fmt.Errorf("chave de publicador %s: %w", keyPath, err)
	}
	fmt.Fprintf(stderr, "chave %s passou o posto para %s; a antiga ficou em %s\n",
		libpkg.KeyFingerprint(old.Public().(ed25519.PublicKey)), libpkg.KeyFingerprint(next.Public().(ed25519.PublicKey)), keyPath+libpkg.PrevSuffix)
	fmt.Fprintln(stdout, libpkg.KeyFingerprint(next.Public().(ed25519.PublicKey)))
	return nil
}

func runLibExport(o libExportOptions, stdin io.Reader, stdout, stderr io.Writer) error {
	dbPath, _ := filepath.Abs(o.DB)
	keyPath := publisherKeyPath(o.DB, o.Key)
	var key ed25519.PrivateKey
	var conn *sql.DB
	var err error
	if o.Key == "" && hasLogin(o.DB) {
		key, conn, err = openWithVaultPublisher(dbPath, keyPath, stdin, stderr)
		if err != nil {
			return err
		}
	} else {
		var created bool
		if key, created, err = libpkg.LoadOrCreateKey(keyPath); err != nil {
			return fmt.Errorf("chave de publicador %s: %w", keyPath, err)
		}
		if created {
			fmt.Fprintf(stderr, "chave de publicador criada em %s (impressão %s): ela entra nos backups; guarde também uma cópia fora deste computador\n", keyPath, libpkg.KeyFingerprint(key.Public().(ed25519.PublicKey)))
		}
		if conn, err = openKeyed(dbPath, stdin, stderr); err != nil {
			return err
		}
	}
	defer conn.Close()
	rotations, err := libpkg.LoadRotations(keyPath)
	if err != nil {
		return fmt.Errorf("rotações da chave de publicador: %w", err)
	}
	fp := libpkg.KeyFingerprint(key.Public().(ed25519.PublicKey))
	raw, m, err := server.ExportLibraryPackage(conn, o.Library, server.PackageOptions{Version: o.Version, License: o.License, Author: o.Author, Rotations: rotations}, key)
	switch {
	case errors.Is(err, server.ErrNoWorkspace):
		return fmt.Errorf("a biblioteca %q não existe em %s", o.Library, dbPath)
	case errors.Is(err, server.ErrNotLibrary):
		return fmt.Errorf("%q é um workspace, não uma biblioteca", o.Library)
	case errors.Is(err, server.ErrForeignExport):
		return fmt.Errorf("a biblioteca %q veio de fora: compartilhe o pacote que o publicador fez", o.Library)
	case errors.Is(err, server.ErrNotPublished):
		return fmt.Errorf("a biblioteca %q não tem essa versão publicada: publique antes de exportar", o.Library)
	case err != nil:
		return err
	}
	out := o.Out
	if out == "" {
		out = fmt.Sprintf("%s-v%d%s", m.Library.ID, m.Version, libpkg.Ext)
	}
	tmp := out + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, out); err != nil {
		os.Remove(tmp)
		return err
	}
	fmt.Fprintf(stderr, "%q v%d exportada, assinada pela chave %s\n", m.Library.Name, m.Version, fp)
	fmt.Fprintln(stdout, out)
	return nil
}

func runLibImport(o libImportOptions, stdin io.Reader, stdout, stderr io.Writer) error {
	dbPath, _ := filepath.Abs(o.DB)
	info, err := os.Stat(o.File)
	if err != nil {
		return err
	}
	if info.Size() > libpkg.MaxPackage {
		return fmt.Errorf("%s: %w", o.File, libpkg.ErrTooLarge)
	}
	raw, err := os.ReadFile(o.File)
	if err != nil {
		return err
	}
	conn, err := openKeyed(dbPath, stdin, stderr)
	if err != nil {
		return err
	}
	defer conn.Close()
	res, err := server.ImportLibraryPackage(conn, raw, server.ImportOptions{Source: server.SourceFile, AcceptNewKey: o.AcceptNewKey})
	if changed, ok := errors.AsType[*server.KeyChangedError](err); ok {
		return fmt.Errorf("%s: a biblioteca %q segue a chave %s, mas o pacote foi assinado pela chave %s sem rotação da antiga: "+
			"pode não ser do mesmo publicador. Confirme com ele e importe de novo com --accept-new-key", o.File, changed.Library, changed.Old, changed.New)
	}
	if err != nil {
		return fmt.Errorf("%s: %w", o.File, err)
	}
	m := res.Package.Manifest
	what := "importada"
	switch {
	case res.Unchanged:
		what = "já estava aqui"
	case res.Updated:
		what = "atualizada"
	}
	fmt.Fprintf(stderr, "%q v%d %s em %s, publicador %s\n", m.Library.Name, m.Version, what, dbPath, libpkg.KeyFingerprint(res.Package.Publisher))
	if res.KeyChanged {
		fmt.Fprintf(stderr, "a biblioteca agora segue a chave %s (antes %s)\n", libpkg.KeyFingerprint(res.Package.Publisher), res.OldKey)
	}
	fmt.Fprintln(stdout, m.Library.ID)
	return nil
}

func hasLogin(db string) bool {
	dbPath, _ := filepath.Abs(db)
	return keystore.Exists(dbPath + ".keys")
}

var errNoVaultPublisher = errors.New("o chaveiro ainda não tem a chave de publicador: ligue o servidor e destrave uma vez (ele copia a chave antiga ou cria uma nova no chaveiro), ou publique pelo app")

func openWithVaultPublisher(dbPath, keyPath string, stdin io.Reader, stderr io.Writer) (ed25519.PrivateKey, *sql.DB, error) {
	sealed, err := keystore.Load(dbPath + ".keys")
	if err != nil {
		return nil, nil, err
	}
	ks, _, err := openSealed(sealed, stdin, stderr)
	if err != nil {
		return nil, nil, err
	}
	defer ks.Wipe()
	var key ed25519.PrivateKey
	if raw := ks.Key(libpkg.VaultKey); len(raw) > 0 {
		if key, err = libpkg.ParseKey(raw); err != nil {
			return nil, nil, fmt.Errorf("chave de publicador no chaveiro: %w", err)
		}
	} else if key, err = libpkg.LoadKey(keyPath); errors.Is(err, fs.ErrNotExist) {
		return nil, nil, errNoVaultPublisher
	} else if err != nil {
		return nil, nil, fmt.Errorf("chave de publicador %s: %w", keyPath, err)
	}
	var dbKey []byte
	if enc, err := sqlitedriver.Encrypted(dbPath); err != nil {
		return nil, nil, err
	} else if enc {
		if dbKey = ks.Key(server.DBKey); dbKey == nil {
			return nil, nil, fmt.Errorf("o chaveiro %s.keys não tem a chave do banco", dbPath)
		}
	}
	conn, err := server.OpenDBKey(dbPath, dbKey)
	return key, conn, err
}
