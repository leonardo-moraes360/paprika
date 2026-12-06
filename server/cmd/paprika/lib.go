package main

import (
	"crypto/ed25519"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/spf13/cobra"

	"github.com/leonardo-moraes360/paprika/server/internal/libpkg"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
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
	DB   string
	File string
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
	cmd.AddCommand(newLibExportCmd(h), newLibImportCmd(h))
	return cmd
}

func newLibExportCmd(h handlers) *cobra.Command {
	var o libExportOptions
	cmd := &cobra.Command{
		Use:   "export ID_DA_BIBLIOTECA",
		Short: "Exporta uma versão publicada como pacote assinado",
		Long: "Exporta uma versão publicada da biblioteca (a mais recente, sem --version) como pacote " + libpkg.Format + ":\n" +
			"um zip com o manifesto, a assinatura ed25519 do publicador e o snapshot da versão.\n" +
			"Na primeira vez cria a chave de publicador em <db>" + libpkg.KeySuffix + " (0600): quem importar\n" +
			"seus pacotes reconhece você por ela, então guarde uma cópia fora deste computador.",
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
			"e só então cria a biblioteca com a versão que o pacote traz. Uma biblioteca com o mesmo id não é\n" +
			"substituída.",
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
	return cmd
}

func runLibExport(o libExportOptions, stdin io.Reader, stdout, stderr io.Writer) error {
	dbPath, _ := filepath.Abs(o.DB)
	keyPath := o.Key
	if keyPath == "" {
		keyPath = dbPath + libpkg.KeySuffix
	}
	key, created, err := libpkg.LoadOrCreateKey(keyPath)
	if err != nil {
		return fmt.Errorf("chave de publicador %s: %w", keyPath, err)
	}
	fp := libpkg.KeyFingerprint(key.Public().(ed25519.PublicKey))
	if created {
		fmt.Fprintf(stderr, "chave de publicador criada em %s (impressão %s): guarde uma cópia fora deste computador\n", keyPath, fp)
	}
	conn, err := openKeyed(dbPath, stdin, stderr)
	if err != nil {
		return err
	}
	defer conn.Close()
	raw, m, err := server.ExportLibraryPackage(conn, o.Library, server.PackageOptions{Version: o.Version, License: o.License, Author: o.Author}, key)
	switch {
	case errors.Is(err, server.ErrNoWorkspace):
		return fmt.Errorf("a biblioteca %q não existe em %s", o.Library, dbPath)
	case errors.Is(err, server.ErrNotLibrary):
		return fmt.Errorf("%q é um workspace, não uma biblioteca", o.Library)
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
	p, err := server.ImportLibraryPackage(conn, raw)
	if err != nil {
		return fmt.Errorf("%s: %w", o.File, err)
	}
	m := p.Manifest
	fmt.Fprintf(stderr, "%q v%d importada em %s, publicador %s\n", m.Library.Name, m.Version, dbPath, libpkg.KeyFingerprint(p.Publisher))
	fmt.Fprintln(stdout, m.Library.ID)
	return nil
}
