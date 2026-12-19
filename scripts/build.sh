#!/usr/bin/env bash
# Bundles three.js r128 (+ bloom, orbit controls), the brain mesh and the plugin source into plugin/main.js
set -e
cd "$(dirname "$0")/.."
E=node_modules/three/examples/js
{
echo "function loadThree(){ var module={exports:{}}; var exports=module.exports; var define=undefined;"
cat node_modules/three/build/three.min.js
echo ";var THREE=module.exports;"
for f in shaders/CopyShader.js shaders/LuminosityHighPassShader.js postprocessing/Pass.js postprocessing/EffectComposer.js postprocessing/RenderPass.js postprocessing/ShaderPass.js postprocessing/MaskPass.js postprocessing/UnrealBloomPass.js controls/OrbitControls.js; do
  [ -f "$E/$f" ] && { echo "/* $f */"; cat "$E/$f"; echo; }
done
echo "return THREE; }"
cat src/brainmesh.js
cat src/brain.js
} > plugin/main.js
echo "built plugin/main.js"
