import os

DIR = os.path.dirname(os.path.abspath(__file__))
fp = os.path.join(DIR, "AnalysisTableEditorView.vue")

with open(fp, "r", encoding="utf-8") as f:
    content = f.read()

old = 'watch([currentStep, () => currentStep.value?.config], () => {\n  if (currentStep.value?.stepType === ' + "'chart'" + ') {\n    fetchChartData();\n  }\n}, { deep: true });'

new = 'watch([currentStep, () => currentStep.value?.config], () => {\n  if (currentStep.value?.stepType === ' + "'chart'" + ') {\n    fetchChartData();\n  } else if (currentStep.value) {\n    refreshPreview();\n  }\n}, { deep: true });'

if old in content:
    content = content.replace(old, new)
    with open(fp, "w", encoding="utf-8") as f:
        f.write(content)
    print("Fix 3: watch expanded to non-chart steps")
else:
    print("Pattern not found, trying alternative...")
    # Try simpler search
    idx = content.find("fetchChartData();")
    if idx >= 0:
        chunk = content[idx-50:idx+50]
        print(f"Context: {repr(chunk)}")
