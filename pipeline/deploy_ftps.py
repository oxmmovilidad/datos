#!/usr/bin/env python3
"""Deploy web/ (or only web/data/) to Dinahosting via explicit FTPS (TLS).

Reads credentials strictly from environment variables (GitHub Secrets or local shell):
  FTP_HOST       (default: oxm-es.espacioseguro.com)
  FTP_PORT       (default: 21)
  FTP_USER       (required)
  FTP_PASS       (required)
  FTP_REMOTE_DIR (default: /www/datos)

Usage:
  python3 pipeline/deploy_ftps.py              # Full web/ deploy
  python3 pipeline/deploy_ftps.py --data-only  # Only web/data/ (fast daily sync)
"""

import argparse
import ftplib
import os
import ssl
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
SOCKET_TIMEOUT = 45
MAX_CONNECT_ATTEMPTS = 4
MAX_FILE_ATTEMPTS = 3


class ReusedSessionFTP_TLS(ftplib.FTP_TLS):
    """Explicit FTPS with TLS session reuse required by Dinahosting/Pure-FTPd."""

    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.context.wrap_socket(
                conn,
                server_hostname=self.host,
                session=self.sock.session,
            )
        return conn, size


def safe_close(ftp) -> None:
    if ftp is None:
        return
    try:
        ftp.quit()
    except Exception:
        try:
            ftp.close()
        except Exception:
            pass


def connect_ftps(host: str, port: int, user: str, passwd: str) -> ReusedSessionFTP_TLS:
    last_err = None
    for attempt in range(1, MAX_CONNECT_ATTEMPTS + 1):
        ftp = None
        try:
            ctx = ssl.create_default_context()
            ftp = ReusedSessionFTP_TLS(context=ctx)
            ftp.connect(host, port, timeout=SOCKET_TIMEOUT)
            ftp.login(user, passwd)
            ftp.prot_p()
            ftp.set_pasv(True)
            return ftp
        except Exception as exc:
            last_err = exc
            safe_close(ftp)
            wait_s = attempt * 4
            print(
                f"  [reintento conexión {attempt}/{MAX_CONNECT_ATTEMPTS}] "
                f"{type(exc).__name__}: {exc} (esperando {wait_s}s)...",
                flush=True,
            )
            if attempt < MAX_CONNECT_ATTEMPTS:
                time.sleep(wait_s)
    raise RuntimeError(f"No se pudo conectar por FTPS tras {MAX_CONNECT_ATTEMPTS} intentos: {last_err}") from last_err


def ensure_remote_dir(ftp: ftplib.FTP_TLS, remote_dir: str) -> None:
    parts = [p for p in remote_dir.strip("/").split("/") if p]
    curr = ""
    for part in parts:
        curr += "/" + part
        try:
            ftp.cwd(curr)
        except ftplib.error_perm:
            ftp.mkd(curr)
            ftp.cwd(curr)


def cleanup_remote_file(ftp: ftplib.FTP_TLS, filename: str) -> None:
    try:
        ftp.delete(filename)
    except Exception:
        pass


def upload_file_atomic(ftp: ftplib.FTP_TLS, local_path: Path) -> str:
    """Sube primero a <nombre>.oxm_tmp y renombra atómicamente (RNFR/RNTO).

    Si el servidor rechazara RNFR/RNTO, limpia el temporal y hace fallback a STOR directo.
    Devuelve el modo usado ('atomic' o 'direct').
    """
    tmp_name = f"{local_path.name}.oxm_tmp"
    try:
        with local_path.open("rb") as fh:
            ftp.storbinary(f"STOR {tmp_name}", fh)
    except Exception:
        cleanup_remote_file(ftp, tmp_name)
        raise

    try:
        ftp.rename(tmp_name, local_path.name)
        return "atomic"
    except (ftplib.error_perm, ftplib.error_temp) as rename_exc:
        cleanup_remote_file(ftp, tmp_name)
        print(
            f"  [fallback STOR directo para {local_path.name}: rename rechazado ({rename_exc})]",
            flush=True,
        )
        with local_path.open("rb") as fh:
            ftp.storbinary(f"STOR {local_path.name}", fh)
        return "direct"
    except Exception:
        cleanup_remote_file(ftp, tmp_name)
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description="Deploy OXM Dashboard via FTPS.")
    parser.add_argument(
        "--data-only",
        action="store_true",
        help="Subir únicamente web/data/ (más rápido para actualizaciones diarias).",
    )
    args = parser.parse_args()

    host = os.environ.get("FTP_HOST", "oxm-es.espacioseguro.com").strip()
    port = int(os.environ.get("FTP_PORT", "21"))
    user = os.environ.get("FTP_USER", "").strip()
    passwd = os.environ.get("FTP_PASS", "").strip()
    remote_root = "/" + os.environ.get("FTP_REMOTE_DIR", "/www/datos").strip("/")

    if not user or not passwd:
        print("ERROR: Define las variables de entorno FTP_USER y FTP_PASS.", file=sys.stderr)
        return 1

    scan_dir = WEB_DIR / "data" if args.data_only else WEB_DIR
    files = sorted(
        p for p in scan_dir.rglob("*")
        if p.is_file() and p.name != ".DS_Store" and not p.name.endswith(".oxm_tmp")
    )
    if not files:
        print(f"No hay archivos que subir en {scan_dir}.", file=sys.stderr)
        return 1

    ftp = connect_ftps(host, port, user, passwd)
    created_dirs = set()
    total_bytes = 0

    try:
        for idx, local_path in enumerate(files, 1):
            rel = local_path.relative_to(WEB_DIR)
            remote_dir = remote_root if str(rel.parent) == "." else f"{remote_root}/{rel.parent.as_posix()}"
            size = local_path.stat().st_size

            for attempt in range(1, MAX_FILE_ATTEMPTS + 1):
                try:
                    if remote_dir not in created_dirs:
                        ensure_remote_dir(ftp, remote_dir)
                        created_dirs.add(remote_dir)
                    else:
                        ftp.cwd(remote_dir)
                    upload_mode = upload_file_atomic(ftp, local_path)
                    break
                except Exception as exc:
                    if attempt >= MAX_FILE_ATTEMPTS:
                        raise
                    wait_s = attempt * 3
                    print(
                        f"  [reintento archivo {rel.as_posix()} {attempt}/{MAX_FILE_ATTEMPTS}] "
                        f"{type(exc).__name__}: {exc} (reconectando en {wait_s}s)...",
                        flush=True,
                    )
                    safe_close(ftp)
                    time.sleep(wait_s)
                    ftp = connect_ftps(host, port, user, passwd)
                    created_dirs.clear()

            total_bytes += size
            print(f"  [{idx:02d}/{len(files)}] {rel.as_posix()} ({size:,} B · {upload_mode})", flush=True)
    finally:
        safe_close(ftp)

    print(f"Despliegue FTPS completado: {len(files)} archivos ({total_bytes / 1024:.1f} KB) en {remote_root}.", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
