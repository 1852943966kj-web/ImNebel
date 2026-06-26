import os, re

DIR = os.path.dirname(os.path.abspath(__file__))
fp = os.path.join(DIR, "AnalysisTableEditorView.vue")

with open(fp, "r", encoding="utf-8") as f:
    content = f.read()

lines = content.split("\n")

# Find key functions by line number
for i, line in enumerate(lines):
    if "function selectStep" in line:
        print(f"L{i+1}: selectStep: {line.strip()}")
        # Show next 2 lines
        for j in range(1, 4):
            if i+j < len(lines):
                print(f"  L{i+j+1}: {lines[i+j].strip()}")
    
    if line.strip().startswith("onMounted(async"):
        print(f"L{i+1}: onMounted: {line.strip()}")
    
    if "watch([currentStep" in line or "watch(currentStep" in line:
        print(f"L{i+1}: watch: {line.strip()}")
        for j in range(1, 6):
            if i+j < len(lines):
                print(f"  L{i+j+1}: {lines[i+j].strip()}")

    if "async function refreshPreview" in line:
        print(f"L{i+1}: refreshPreview: {line.strip()}")
        for j in range(1, 6):
            if i+j < len(lines):
                print(f"  L{i+j+1}: {lines[i+j].strip()}")
