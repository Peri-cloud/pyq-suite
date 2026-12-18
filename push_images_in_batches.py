"""
Pushes the images/ folder to GitHub in small batches to avoid the
HTTP 408 timeout that a single giant push triggers.

Safe to stop and re-run: batches already committed are skipped,
and a batch with nothing new to add/commit is treated as already done.

Usage: python push_images_in_batches.py
Run this from inside the pyq-suite-site folder.
"""
import os, subprocess, sys

IMAGES_DIR = "images"
BATCH_SIZE = 150
LISTFILE = "_batch_paths.txt"

def run(cmd, allow_fail=False):
    print(">", " ".join(cmd))
    r = subprocess.run(cmd, shell=False)
    if r.returncode != 0 and not allow_fail:
        print("Command failed with exit code", r.returncode)
        sys.exit(1)
    return r.returncode

def git(args, allow_fail=False):
    return run(["git"] + args, allow_fail=allow_fail)

entries = sorted(os.listdir(IMAGES_DIR))
batches = [entries[i:i+BATCH_SIZE] for i in range(0, len(entries), BATCH_SIZE)]

print("Found", len(entries), "entries in", IMAGES_DIR, "->", len(batches), "batches of up to", BATCH_SIZE)

for i, batch in enumerate(batches, start=1):
    print()
    print("=== Batch", i, "of", len(batches), "(", len(batch), "files ) ===")
    paths = [os.path.join(IMAGES_DIR, name) for name in batch]
    with open(LISTFILE, "w", encoding="utf-8") as f:
        f.write("\n".join(paths))

    git(["add", "--pathspec-from-file=" + LISTFILE])

    commit_rc = git(["commit", "-m", "Add images batch %d of %d" % (i, len(batches))], allow_fail=True)
    if commit_rc != 0:
        print("(nothing new to commit in this batch - already done, or no changes)")

    push_rc = git(["push", "origin", "main"], allow_fail=True)
    if push_rc != 0:
        print("Push failed for batch", i, "- re-run this script to retry (already-committed batches will be skipped).")
        if os.path.exists(LISTFILE):
            os.remove(LISTFILE)
        sys.exit(1)

if os.path.exists(LISTFILE):
    os.remove(LISTFILE)
print()
print("All batches pushed successfully.")
