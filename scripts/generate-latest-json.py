#!/usr/bin/env python3
"""Gera o `latest.json` do updater do Tauri a partir dos artefactos da release.

Lê os ficheiros descarregados pelo job publish (NSIS .exe, AppImage,
.app.tar.gz e os respectivos .sig) e escreve o manifesto servido em
/releases/latest/download/latest.json, uma entrada por plataforma:

    windows-x86_64, darwin-aarch64, darwin-x86_64, linux-x86_64

O build macOS é universal (um só .app.tar.gz): esse ficheiro alimenta as
duas chaves darwin-*. Falha (exit != 0) se faltar assinatura ou plataforma,
para nunca publicar um manifesto que os clientes rejeitam.
"""

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

REQUIRED_KEYS = ("windows-x86_64", "darwin-aarch64", "darwin-x86_64", "linux-x86_64")


def platform_keys(filename: str) -> list[str]:
    """Chaves de plataforma do updater para um artefacto (vazio = ignorar)."""
    lower = filename.lower()
    is_arm = "aarch64" in lower or "arm64" in lower
    if lower.endswith(".exe"):
        return ["windows-aarch64" if is_arm else "windows-x86_64"]
    if lower.endswith(".appimage"):
        return ["linux-aarch64" if is_arm else "linux-x86_64"]
    if lower.endswith(".app.tar.gz"):
        if is_arm:
            return ["darwin-aarch64"]
        if "x86_64" in lower:
            return ["darwin-x86_64"]
        # Sem token de arquitectura: bundle universal, serve as duas.
        return ["darwin-aarch64", "darwin-x86_64"]
    return []


def build_latest(artifacts_dir: Path, version: str, repo: str, tag: str,
                 notes: str = "") -> dict:
    platforms: dict[str, dict] = {}
    missing_signatures: list[str] = []
    conflicts: list[str] = []

    for path in sorted(p for p in artifacts_dir.rglob("*") if p.is_file()):
        keys = platform_keys(path.name)
        if not keys:
            continue
        sig_path = path.with_name(path.name + ".sig")
        if not sig_path.is_file():
            missing_signatures.append(path.name)
            continue
        signature = sig_path.read_text(encoding="utf-8").strip()
        if not signature:
            missing_signatures.append(path.name)
            continue
        url = f"https://github.com/{repo}/releases/download/{tag}/{quote(path.name)}"
        for key in keys:
            entry = {"signature": signature, "url": url}
            if key in platforms and platforms[key] != entry:
                conflicts.append(f"{key}: {platforms[key]['url']} vs {url}")
            platforms[key] = entry

    missing = [key for key in REQUIRED_KEYS if key not in platforms]
    if missing:
        raise ValueError(
            "latest.json incompleto: faltam plataformas "
            + ", ".join(missing)
            + (f"; sem assinatura: {', '.join(missing_signatures)}" if missing_signatures else "")
        )
    if missing_signatures:
        raise ValueError(f"sem assinatura (.sig) para: {', '.join(missing_signatures)}")
    if conflicts:
        raise ValueError(f"plataformas duplicadas/conflito: {'; '.join(conflicts)}")

    return {
        "version": version.removeprefix("v"),
        "notes": notes,
        "pub_date": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "platforms": {key: platforms[key] for key in REQUIRED_KEYS},
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artifacts-dir", default="artifacts", help="Pasta com os artefactos descarregados")
    parser.add_argument("--version", required=True, help="Versão sem o prefixo v (ex.: 1.0.1)")
    parser.add_argument("--repo", default="Nihhiu/Strawberry", help="owner/repo do GitHub")
    parser.add_argument("--tag", default=None, help="Tag da release (por omissão: v{version})")
    parser.add_argument("--notes-file", default=None, help="Markdown das notas da release (opcional)")
    parser.add_argument("--out", default="latest.json", help="Ficheiro a escrever")
    args = parser.parse_args()

    artifacts_dir = Path(args.artifacts_dir)
    if not artifacts_dir.is_dir():
        print(f"pasta de artefactos não encontrada: {artifacts_dir}", file=sys.stderr)
        return 1

    notes = ""
    if args.notes_file:
        notes_path = Path(args.notes_file)
        if notes_path.is_file():
            notes = notes_path.read_text(encoding="utf-8")

    try:
        latest = build_latest(
            artifacts_dir,
            version=args.version,
            repo=args.repo,
            tag=args.tag or f"v{args.version.removeprefix('v')}",
            notes=notes,
        )
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    out = Path(args.out)
    out.write_text(json.dumps(latest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"escrito {out} ({', '.join(latest['platforms'])})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
