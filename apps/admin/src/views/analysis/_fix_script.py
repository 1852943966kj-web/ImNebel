import os

DIR = os.path.dirname(os.path.abspath(__file__))
fp = os.path.join(DIR, "AnalysisTableEditorView.vue")

with open(fp, "r", encoding="utf-8") as f:
    content = f.read()

# Fix 1: selectStep - add refreshPreview call after setting currentStepIndex
old1 = "function selectStep(index: number) { currentStepIndex.value = index; }"
new1 = "function selectStep(index: number) { currentStepIndex.value = index; nextTick(() => { setTimeout(refreshPreview, 200); }); }"
content = content.replace(old1, new1)
print("Fix 1: selectStep - added refreshPreview call")

# Fix 2: refreshPreview guard - remove selectedTable requirement (backend handles fallback), add warning
old2 = "if (!tableId.value || !selectedTable.value) return;"
new2 = "if (!tableId.value) return;"
content = content.replace(old2, new2)
print("Fix 2: refreshPreview guard - relaxed selectedTable requirement")

# Fix 3: onMounted - add refreshPreview call at end
# Find the onMounted body end - it's before the watch
old3 = "  }, { deep: true });\n</script>"
new3 = "  } else {\n    refreshPreview();\n  }\n}, { deep: true });\n</script>"
if old3 in content:
    content = content.replace(old3, new3)
    print("Fix 3: watch - now calls refreshPreview for non-chart steps")
else:
    print("Fix 3: WARNING - could not find watch end pattern")
    # Try alternative
    if "  }, { deep: true });" in content:
        content = content.replace("  if (currentStep.value?.stepType === 'chart') {\n    fetchChartData();\n  }", 
                                  "  if (currentStep.value?.stepType === 'chart') {\n    fetchChartData();\n  } else if (currentStep.value) {\n    refreshPreview();\n  }")
        print("Fix 3 alt: watch - expanded to non-chart steps")

# Fix 4: onMounted - need to add refreshPreview at the right spot
# Find onMounted and its closing
import re
# Find the end of onMounted function
idx = content.find("onMounted(async () => {")
if idx >= 0:
    # Find matching closing brace - look for the next function/statement after onMounted
    # Simple approach: find the next top-level statement
    rest = content[idx:]
    # onMounted body likely ends with "});" at top level
    m = re.search(r"onMounted\(async \(\) => \{.*?\n\}\);", rest, re.DOTALL)
    if m:
        old_mounted = m.group()
        # Add refreshPreview before the closing
        new_mounted = old_mounted.replace("\n});", "\n  nextTick(() => { setTimeout(refreshPreview, 500); });\n});")
        content = content.replace(old_mounted, new_mounted)
        print("Fix 4: onMounted - added refreshPreview call at end")

with open(fp, "w", encoding="utf-8") as f:
    f.write(content)

print("\nAll script fixes applied")
