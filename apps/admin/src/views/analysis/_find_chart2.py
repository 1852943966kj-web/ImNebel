import os, re

DIR = os.path.dirname(os.path.abspath(__file__))
fp = os.path.join(DIR, "AnalysisTableEditorView.vue")

with open(fp, "r", encoding="utf-8") as f:
    content = f.read()

# Find the computed definition in the script
idx = content.find("const chartPreviewOption = computed")
if idx >= 0:
    # Find the end of this computed (matching closing brace)
    # Count braces from the start
    brace_count = 0
    started = False
    end_idx = idx
    for i in range(idx, len(content)):
        if content[i] == '(':
            brace_count += 1
            started = True
        elif content[i] == ')':
            brace_count -= 1
        if started and brace_count == 0:
            end_idx = i + 1
            break
    
    chunk = content[idx:end_idx]
    print(f"chartPreviewOption: {len(chunk)} chars")
    print(chunk[:5000])
else:
    print("chartPreviewOption computed not found in script")
    # Try finding it in the file
    lines = content.split("\n")
    for i, line in enumerate(lines):
        if "chartPreviewOption" in line:
            print(f"L{i+1}: {line.strip()[:120]}")
