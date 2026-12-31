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
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"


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
        if p.is_file() and p.name != ".DS_Store"
    )
    if not files:
        print(f"No hay archivos que subir en {scan_dir}.", file=sys.stderr)
        return 1

    ctx = ssl.create_default_context()
    ftp = ReusedSessionFTP_TLS(context=ctx)
    ftp.connect(host, port, timeout=25)
    ftp.login(user, passwd)
    ftp.prot_p()
    ftp.set_pasv(True)

    created_dirs = set()
    total_bytes = 0
    for idx, local_path in enumerate(files, 1):
        rel = local_path.relative_to(WEB_DIR)
        remote_dir = remote_root if str(rel.parent) == "." else f"{remote_root}/{rel.parent.as_posix()}"
        if remote_dir not in created_dirs:
            ensure_remote_dir(ftp, remote_dir)
            created_dirs.add(remote_dir)
        else:
            ftp.cwd(remote_dir)
        size = local_path.stat().st_size
        with local_path.open("rb") as fh:
            ftp.storbinary(f"STOR {local_path.name}", fh)
        total_bytes += size
        print(f"  [{idx:02d}/{len(files)}] {rel.as_posix()} ({size:,} B)")

    ftp.quit()
    print(f"Despliegue FTPS completado: {len(files)} archivos ({total_bytes / 1024:.1f} KB) en {remote_root}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
