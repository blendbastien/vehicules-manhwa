"""Construit et vérifie l'archive Foundry à partir du dépôt."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
manifest = json.loads((ROOT / "module.json").read_text(encoding="utf-8"))
module = manifest["id"]
version = manifest["version"]
url = "https://github.com/blendbastien/vehicules-manhwa/releases"
assert module == "vehicules-manhwa"
assert manifest["manifest"] == url + "/latest/download/module.json"
assert manifest["download"] == f"{url}/download/v{version}/{module}.zip"
assert manifest["compatibility"]["verified"] == "13"
assert set(manifest["documentTypes"]["Actor"]) == {"property", "vehicle"}
files = {"module.json", "README.md", "DOCUMENTATION.md"}
for folder in ("lang", "scripts", "styles"):
    files.update(p.relative_to(ROOT).as_posix() for p in (ROOT / folder).rglob("*")
                 if p.is_file() and p.suffix in {".js", ".css", ".json", ".svg"})
for name in manifest["styles"] + manifest["esmodules"] + ["styles/horizon.svg"]:
    assert name in files, name
for language in manifest["languages"]:
    assert language["path"] in files
    json.loads((ROOT / language["path"]).read_text(encoding="utf-8"))

out = ROOT / f"{module}.zip"
with ZipFile(out, "w") as archive:
    for name in sorted(files):
        entry = ZipInfo(f"{module}/{name}")
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, (ROOT / name).read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)

digest = hashlib.sha256()
with ZipFile(out) as archive:
    assert archive.testzip() is None
    assert len(archive.namelist()) == len(files)
    for name in sorted(files):
        data = archive.read(f"{module}/{name}")
        assert data == (ROOT / name).read_bytes(), name
        digest.update(name.encode() + b"\0" + hashlib.sha256(data).digest())
print(f"{module} {version} · {len(files)} fichiers vérifiés")
print("SHA256 du ZIP", hashlib.sha256(out.read_bytes()).hexdigest())
print("SHA256 du contenu", digest.hexdigest())
