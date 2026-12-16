import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Single entry point for asset loading. Later: DRACOLoader / KTX2Loader for
// optimized runtime copies of Tripo assets, FBX/GLB animation clip libraries, audio.
export class AssetLoader {
  constructor({ onProgress } = {}) {
    this.manager = new LoadingManager();
    this.gltf = new GLTFLoader(this.manager);
    this.onProgress = onProgress;
  }

  loadGLTF(url) {
    return new Promise((resolve, reject) => {
      this.gltf.load(
        url,
        resolve,
        (e) => {
          if (e.lengthComputable && e.total > 0) this.onProgress?.(e.loaded / e.total);
        },
        (err) => reject(err instanceof Error ? err : new Error(`Failed to load ${url}`)),
      );
    });
  }
}
