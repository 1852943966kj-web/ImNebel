import os, re

DIR = os.path.dirname(os.path.abspath(__file__))
fp = os.path.join(DIR, "AnalysisTableEditorView.vue")

with open(fp, "r", encoding="utf-8") as f:
    content = f.read()

# Find chartPreviewOption computed
idx = content.find("chartPreviewOption")
if idx >= 0:
    # Find the full computed block
    end = content.find("const configTab", idx)
    if end < 0:
        end = content.find("const labelPosition", idx)
    if end < 0:
        end = content.find("// ===== WYSIWYG", idx)
    
    chunk = content[idx:end] if end > idx else content[idx:idx+5000]
    # Print first 2000 chars
    print(chunk[:2000])
    print(f"\n... (total {len(chunk)} chars)")
