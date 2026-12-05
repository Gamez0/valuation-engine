"""Run the supplied synthetic example in a file-enabled Python session with Node."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess

def verify_example(directory: Path) -> dict:
    manifest = json.loads((directory / "manifest.json").read_text())
    bundle = directory / "valuation.mjs"
    if hashlib.sha256(bundle.read_bytes()).hexdigest() != manifest["sha256"]:
        raise ValueError("Bundle SHA-256 mismatch")
    node = shutil.which("node")
    if not node:
        raise RuntimeError("This session does not provide a Node.js executable")
    result_file = directory / "chatgpt-result.json"
    prefix = [node, str(bundle)]
    input_args = ["--input", str(directory / "synthetic-research.json")]
    subprocess.run([*prefix, "evaluate", *input_args, "--output", str(result_file)],
                   check=True, capture_output=True, text=True)
    result = json.loads(result_file.read_text())
    expected = json.loads((directory / "synthetic-expected.json").read_text())
    if result != expected:
        raise ValueError("Evaluation did not match the synthetic expected result")
    verified = subprocess.run([*prefix, "verify", *input_args, "--result", str(result_file)],
                              check=True, capture_output=True, text=True)
    check = json.loads(verified.stdout)
    if check != json.loads((directory / "synthetic-verify-expected.json").read_text()):
        raise ValueError("Verification did not match the expected output")
    return check

if __name__ == "__main__":
    import sys
    print(json.dumps(verify_example(Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve())))
