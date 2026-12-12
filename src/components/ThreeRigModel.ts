import * as THREE from 'three';

export interface RigJoint {
  name: string;
  label: string;
  mesh: THREE.Object3D;
  initialRotation: THREE.Euler;
  position: THREE.Vector3;
}

export type AnimationClipType = 'idle' | 'walk' | 'combat' | 'wave' | 'zen';
export type ModelShapeType = 'mecha' | 'sphere' | 'torus' | 'cube';

export interface MaterialSettings {
  color: string;
  metalness: number;
  roughness: number;
  emissive: string;
  emissiveIntensity: number;
  wireframe: boolean;
  finish: 'pbr' | 'chrome' | 'glass' | 'hologram';
}

export class ProceduralRigCharacter {
  public rootGroup: THREE.Group;
  public skeletonGroup: THREE.Group;
  public joints: Map<string, RigJoint> = new Map();
  public materials: THREE.MeshStandardMaterial[] = [];
  public currentShape: ModelShapeType = 'mecha';
  public currentClip: AnimationClipType = 'idle';
  public isPlaying: boolean = true;
  public playbackSpeed: number = 1.0;
  public timelineTime: number = 0;
  public skeletonVisible: boolean = true;
  public weightPaintMode: boolean = false;
  public activeBoneName: string = 'spine';

  // Shapes
  private mechaGroup: THREE.Group;
  private sphereMesh: THREE.Mesh;
  private torusMesh: THREE.Mesh;
  private cubeMesh: THREE.Mesh;
  private jointVisualizers: THREE.Mesh[] = [];
  private boneLines: THREE.LineSegments | null = null;

  // Materials
  private pbrMaterial: THREE.MeshStandardMaterial;
  private accentMaterial: THREE.MeshStandardMaterial;
  private visorMaterial: THREE.MeshStandardMaterial;
  private jointMaterial: THREE.MeshBasicMaterial;
  private boneLineMaterial: THREE.LineBasicMaterial;
  private heatmapMaterial: THREE.MeshStandardMaterial;
  private savedBaseColor: THREE.Color = new THREE.Color(0x64748b);
  private savedEmissiveColor: THREE.Color = new THREE.Color(0x09111e);

  constructor() {
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'ProceduralCharacterRoot';
    this.skeletonGroup = new THREE.Group();
    this.skeletonGroup.name = 'SkeletonRigHelper';

    // 1. Base PBR Materials (Calm Studio Slate & Sky Cyan)
    this.pbrMaterial = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.72,
      roughness: 0.28,
      emissive: 0x09111e,
      emissiveIntensity: 0.15,
      roughnessMap: null,
    });
    this.materials.push(this.pbrMaterial);

    this.accentMaterial = new THREE.MeshStandardMaterial({
      color: 0x182030,
      metalness: 0.88,
      roughness: 0.22,
      emissive: 0x05070b,
    });
    this.materials.push(this.accentMaterial);

    this.visorMaterial = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.9,
      roughness: 0.1,
      metalness: 0.95,
    });
    this.materials.push(this.visorMaterial);

    this.jointMaterial = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
    });

    this.boneLineMaterial = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      linewidth: 2,
      transparent: true,
      opacity: 0.85,
    });

    this.heatmapMaterial = new THREE.MeshStandardMaterial({
      color: 0x00bbff,
      metalness: 0.1,
      roughness: 0.4,
      emissive: 0x002244,
      emissiveIntensity: 0.3,
    });

    // 2. Build Articulated Mecha Character
    this.mechaGroup = this.buildArticulatedMecha();
    this.rootGroup.add(this.mechaGroup);

    // 3. Build Alternative Shapes for switching
    this.sphereMesh = this.buildSphere();
    this.torusMesh = this.buildTorus();
    this.cubeMesh = this.buildCube();

    this.sphereMesh.visible = false;
    this.torusMesh.visible = false;
    this.cubeMesh.visible = false;

    this.rootGroup.add(this.sphereMesh);
    this.rootGroup.add(this.torusMesh);
    this.rootGroup.add(this.cubeMesh);

    // 4. Build Skeleton Visualizer Lines & Nodes
    this.buildSkeletonVisualizer();
    this.rootGroup.add(this.skeletonGroup);

    this.setSkeletonVisible(true);
  }

  private buildArticulatedMecha(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'CyberMechaCharacter';

    // Ground offset: character feet stand at y = 0
    group.position.y = 0;

    // HIPS / PELVIS (Main Root Joint)
    const hips = new THREE.Group();
    hips.position.set(0, 1.45, 0);
    const hipsMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.26, 0.35, 12),
      this.accentMaterial
    );
    hips.add(hipsMesh);
    group.add(hips);
    this.registerJoint('hips', 'Panggul (Pelvis)', hips);

    // SPINE / TORSO
    const spine = new THREE.Group();
    spine.position.set(0, 0.28, 0);
    const spineMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 0.42, 10),
      this.pbrMaterial
    );
    spine.add(spineMesh);
    hips.add(spine);
    this.registerJoint('spine', 'Tulang Belakang (Spine)', spine);

    // CHEST
    const chest = new THREE.Group();
    chest.position.set(0, 0.38, 0);
    const chestMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.46, 0.42),
      this.pbrMaterial
    );
    chest.add(chestMesh);

    // Core Reactor on Chest
    const reactor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 0.08, 16),
      this.visorMaterial
    );
    reactor.rotation.x = Math.PI / 2;
    reactor.position.set(0, 0, 0.22);
    chest.add(reactor);

    spine.add(chest);
    this.registerJoint('chest', 'Dada (Chest Core)', chest);

    // NECK & HEAD
    const neck = new THREE.Group();
    neck.position.set(0, 0.32, 0);
    const headMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.44, 0.44),
      this.accentMaterial
    );
    headMesh.position.set(0, 0.22, 0);
    neck.add(headMesh);

    // Cyber Visor / Eyes
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.12, 0.14),
      this.visorMaterial
    );
    visor.position.set(0, 0.24, 0.2);
    neck.add(visor);

    chest.add(neck);
    this.registerJoint('head', 'Kepala (Head)', neck);

    // --- LEFT ARM ---
    const leftShoulder = new THREE.Group();
    leftShoulder.position.set(0.48, 0.14, 0);
    const lShMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 12),
      this.accentMaterial
    );
    leftShoulder.add(lShMesh);
    chest.add(leftShoulder);
    this.registerJoint('shoulder_L', 'Bahu Kiri', leftShoulder);

    const leftUpperArm = new THREE.Group();
    leftUpperArm.position.set(0, -0.06, 0);
    const lArmMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.1, 0.48, 10),
      this.pbrMaterial
    );
    lArmMesh.position.set(0, -0.24, 0);
    leftUpperArm.add(lArmMesh);
    leftShoulder.add(leftUpperArm);
    this.registerJoint('upperArm_L', 'Lengan Atas Kiri', leftUpperArm);

    const leftForearm = new THREE.Group();
    leftForearm.position.set(0, -0.48, 0);
    const lForeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.45, 0.18),
      this.accentMaterial
    );
    lForeMesh.position.set(0, -0.22, 0);
    leftForearm.add(lForeMesh);

    const lHand = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 8, 8),
      this.pbrMaterial
    );
    lHand.position.set(0, -0.48, 0);
    leftForearm.add(lHand);

    leftUpperArm.add(leftForearm);
    this.registerJoint('forearm_L', 'Lengan Bawah Kiri', leftForearm);

    // --- RIGHT ARM ---
    const rightShoulder = new THREE.Group();
    rightShoulder.position.set(-0.48, 0.14, 0);
    const rShMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 12),
      this.accentMaterial
    );
    rightShoulder.add(rShMesh);
    chest.add(rightShoulder);
    this.registerJoint('shoulder_R', 'Bahu Kanan', rightShoulder);

    const rightUpperArm = new THREE.Group();
    rightUpperArm.position.set(0, -0.06, 0);
    const rArmMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.1, 0.48, 10),
      this.pbrMaterial
    );
    rArmMesh.position.set(0, -0.24, 0);
    rightUpperArm.add(rArmMesh);
    rightShoulder.add(rightUpperArm);
    this.registerJoint('upperArm_R', 'Lengan Atas Kanan', rightUpperArm);

    const rightForearm = new THREE.Group();
    rightForearm.position.set(0, -0.48, 0);
    const rForeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.45, 0.18),
      this.accentMaterial
    );
    rForeMesh.position.set(0, -0.22, 0);
    rightForearm.add(rForeMesh);

    const rHand = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 8, 8),
      this.pbrMaterial
    );
    rHand.position.set(0, -0.48, 0);
    rightForearm.add(rHand);

    rightUpperArm.add(rightForearm);
    this.registerJoint('forearm_R', 'Lengan Bawah Kanan', rightForearm);

    // --- LEFT LEG ---
    const leftThigh = new THREE.Group();
    leftThigh.position.set(0.24, -0.16, 0);
    const lThighMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.12, 0.62, 10),
      this.pbrMaterial
    );
    lThighMesh.position.set(0, -0.31, 0);
    leftThigh.add(lThighMesh);
    hips.add(leftThigh);
    this.registerJoint('thigh_L', 'Paha Kiri', leftThigh);

    const leftCalf = new THREE.Group();
    leftCalf.position.set(0, -0.62, 0);
    const lCalfMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.62, 0.22),
      this.accentMaterial
    );
    lCalfMesh.position.set(0, -0.31, 0);
    leftCalf.add(lCalfMesh);

    const lFoot = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.12, 0.48),
      this.pbrMaterial
    );
    lFoot.position.set(0, -0.64, 0.1);
    leftCalf.add(lFoot);

    leftThigh.add(leftCalf);
    this.registerJoint('calf_L', 'Lutut & Betis Kiri', leftCalf);

    // --- RIGHT LEG ---
    const rightThigh = new THREE.Group();
    rightThigh.position.set(-0.24, -0.16, 0);
    const rThighMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.12, 0.62, 10),
      this.pbrMaterial
    );
    rThighMesh.position.set(0, -0.31, 0);
    rightThigh.add(rThighMesh);
    hips.add(rightThigh);
    this.registerJoint('thigh_R', 'Paha Kanan', rightThigh);

    const rightCalf = new THREE.Group();
    rightCalf.position.set(0, -0.62, 0);
    const rCalfMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.62, 0.22),
      this.accentMaterial
    );
    rCalfMesh.position.set(0, -0.31, 0);
    rightCalf.add(rCalfMesh);

    const rFoot = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.12, 0.48),
      this.pbrMaterial
    );
    rFoot.position.set(0, -0.64, 0.1);
    rightCalf.add(rFoot);

    rightThigh.add(rightCalf);
    this.registerJoint('calf_R', 'Lutut & Betis Kanan', rightCalf);

    return group;
  }

  private buildSphere(): THREE.Mesh {
    const geo = new THREE.IcosahedronGeometry(1.2, 3);
    const mesh = new THREE.Mesh(geo, this.pbrMaterial);
    mesh.position.set(0, 1.4, 0);
    return mesh;
  }

  private buildTorus(): THREE.Mesh {
    const geo = new THREE.TorusKnotGeometry(0.85, 0.28, 128, 32);
    const mesh = new THREE.Mesh(geo, this.pbrMaterial);
    mesh.position.set(0, 1.4, 0);
    return mesh;
  }

  private buildCube(): THREE.Mesh {
    const geo = new THREE.BoxGeometry(1.6, 1.6, 1.6);
    const mesh = new THREE.Mesh(geo, this.pbrMaterial);
    mesh.position.set(0, 1.4, 0);
    return mesh;
  }

  private registerJoint(key: string, label: string, mesh: THREE.Object3D) {
    this.joints.set(key, {
      name: key,
      label,
      mesh,
      initialRotation: mesh.rotation.clone(),
      position: new THREE.Vector3(),
    });
  }

  private buildSkeletonVisualizer() {
    this.skeletonGroup.clear();
    this.jointVisualizers = [];

    // Joint Spheres
    const jointGeo = new THREE.SphereGeometry(0.065, 8, 8);
    for (const [key] of this.joints.entries()) {
      const jointNode = new THREE.Mesh(jointGeo, this.jointMaterial);
      jointNode.name = `JointNode_${key}`;
      this.skeletonGroup.add(jointNode);
      this.jointVisualizers.push(jointNode);
    }

    // Connective Bone Lines (Hips to Spine, Spine to Chest, Chest to Neck, Shoulders to Elbows, etc)
    const bonePairs = [
      ['hips', 'spine'],
      ['spine', 'chest'],
      ['chest', 'head'],
      ['chest', 'shoulder_L'],
      ['shoulder_L', 'upperArm_L'],
      ['upperArm_L', 'forearm_L'],
      ['chest', 'shoulder_R'],
      ['shoulder_R', 'upperArm_R'],
      ['upperArm_R', 'forearm_R'],
      ['hips', 'thigh_L'],
      ['thigh_L', 'calf_L'],
      ['hips', 'thigh_R'],
      ['thigh_R', 'calf_R'],
    ];

    const positions = new Float32Array(bonePairs.length * 6);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.boneLines = new THREE.LineSegments(lineGeo, this.boneLineMaterial);
    this.skeletonGroup.add(this.boneLines);
  }

  public updateSkeletonVisualizer() {
    if (!this.skeletonVisible && !this.weightPaintMode) {
      this.skeletonGroup.visible = false;
      return;
    }
    this.skeletonGroup.visible = true;

    // Update joint positions in world space
    const bonePairs = [
      ['hips', 'spine'],
      ['spine', 'chest'],
      ['chest', 'head'],
      ['chest', 'shoulder_L'],
      ['shoulder_L', 'upperArm_L'],
      ['upperArm_L', 'forearm_L'],
      ['chest', 'shoulder_R'],
      ['shoulder_R', 'upperArm_R'],
      ['upperArm_R', 'forearm_R'],
      ['hips', 'thigh_L'],
      ['thigh_L', 'calf_L'],
      ['hips', 'thigh_R'],
      ['thigh_R', 'calf_R'],
    ];

    let i = 0;
    const worldPos = new THREE.Vector3();
    for (const [, joint] of this.joints.entries()) {
      joint.mesh.getWorldPosition(worldPos);
      joint.position.copy(worldPos);
      if (this.jointVisualizers[i]) {
        this.jointVisualizers[i].position.copy(worldPos);
      }
      i++;
    }

    // Update connective lines
    if (this.boneLines) {
      const posAttr = this.boneLines.geometry.attributes.position as THREE.BufferAttribute;
      const array = posAttr.array as Float32Array;
      let ptr = 0;
      for (const [aName, bName] of bonePairs) {
        const jA = this.joints.get(aName);
        const jB = this.joints.get(bName);
        if (jA && jB) {
          array[ptr++] = jA.position.x;
          array[ptr++] = jA.position.y;
          array[ptr++] = jA.position.z;
          array[ptr++] = jB.position.x;
          array[ptr++] = jB.position.y;
          array[ptr++] = jB.position.z;
        }
      }
      posAttr.needsUpdate = true;
    }
  }

  public setSkeletonVisible(visible: boolean) {
    this.skeletonVisible = visible;
    this.skeletonGroup.visible = visible;
  }

  public setModelShape(shape: ModelShapeType) {
    this.currentShape = shape;
    this.mechaGroup.visible = shape === 'mecha';
    this.sphereMesh.visible = shape === 'sphere';
    this.torusMesh.visible = shape === 'torus';
    this.cubeMesh.visible = shape === 'cube';
  }

  public updateMaterialSettings(settings: Partial<MaterialSettings>) {
    if (settings.color) {
      const c = new THREE.Color(settings.color);
      this.savedBaseColor.copy(c);
      if (!this.weightPaintMode) {
        this.pbrMaterial.color.copy(c);
      }
      if (this.currentShape !== 'mecha') {
        (this.sphereMesh.material as THREE.MeshStandardMaterial).color.copy(c);
        (this.torusMesh.material as THREE.MeshStandardMaterial).color.copy(c);
        (this.cubeMesh.material as THREE.MeshStandardMaterial).color.copy(c);
      }
    }
    if (typeof settings.metalness === 'number') {
      this.pbrMaterial.metalness = settings.metalness;
    }
    if (typeof settings.roughness === 'number') {
      this.pbrMaterial.roughness = settings.roughness;
    }
    if (settings.emissive) {
      this.savedEmissiveColor.set(settings.emissive);
      if (!this.weightPaintMode) {
        this.pbrMaterial.emissive.set(settings.emissive);
      }
    }
    if (typeof settings.emissiveIntensity === 'number') {
      this.pbrMaterial.emissiveIntensity = settings.emissiveIntensity;
    }
    if (typeof settings.wireframe === 'boolean') {
      this.pbrMaterial.wireframe = settings.wireframe;
      this.accentMaterial.wireframe = settings.wireframe;
      this.visorMaterial.wireframe = settings.wireframe;
    }
  }

  public setWeightPaintMode(enabled: boolean, boneName?: string) {
    this.weightPaintMode = enabled;
    if (boneName) this.activeBoneName = boneName;

    if (enabled) {
      // Switch active materials to weight heatmap gradient
      this.pbrMaterial.color.set(0x00ff88);
      this.pbrMaterial.emissive.set(0x004422);
      this.accentMaterial.color.set(0x0066ff);
      this.visorMaterial.color.set(0x38bdf8);
      this.visorMaterial.emissive.set(0x0284c7);
      this.setSkeletonVisible(true);
    } else {
      // Revert cleanly to calm studio PBR
      this.pbrMaterial.color.copy(this.savedBaseColor);
      this.pbrMaterial.emissive.copy(this.savedEmissiveColor);
      this.accentMaterial.color.set(0x182030);
      this.visorMaterial.color.set(0x38bdf8);
      this.visorMaterial.emissive.set(0x38bdf8);
    }
  }

  public resetPose() {
    for (const [, joint] of this.joints.entries()) {
      joint.mesh.rotation.copy(joint.initialRotation);
    }
  }

  public updateAnimation(delta: number) {
    if (!this.isPlaying) return;

    this.timelineTime += delta * this.playbackSpeed;
    const t = this.timelineTime;

    if (this.currentShape !== 'mecha') {
      // Idle rotate for primitive shapes
      const rotMesh =
        this.currentShape === 'sphere'
          ? this.sphereMesh
          : this.currentShape === 'torus'
            ? this.torusMesh
            : this.cubeMesh;
      rotMesh.rotation.y += delta * 0.8 * this.playbackSpeed;
      rotMesh.rotation.x = Math.sin(t * 0.5) * 0.2;
      return;
    }

    const hips = this.joints.get('hips')?.mesh;
    const spine = this.joints.get('spine')?.mesh;
    const chest = this.joints.get('chest')?.mesh;
    const head = this.joints.get('head')?.mesh;
    const upperArmL = this.joints.get('upperArm_L')?.mesh;
    const forearmL = this.joints.get('forearm_L')?.mesh;
    const upperArmR = this.joints.get('upperArm_R')?.mesh;
    const forearmR = this.joints.get('forearm_R')?.mesh;
    const thighL = this.joints.get('thigh_L')?.mesh;
    const calfL = this.joints.get('calf_L')?.mesh;
    const thighR = this.joints.get('thigh_R')?.mesh;
    const calfR = this.joints.get('calf_R')?.mesh;

    switch (this.currentClip) {
      case 'idle': {
        // Natural gentle idle breathing
        if (hips) hips.position.y = 1.45 + Math.sin(t * 2) * 0.02;
        if (spine) spine.rotation.x = Math.sin(t * 2) * 0.03;
        if (chest) chest.rotation.x = -Math.sin(t * 2) * 0.04;
        if (head) {
          head.rotation.y = Math.sin(t * 0.8) * 0.15;
          head.rotation.x = Math.cos(t * 1.5) * 0.05;
        }
        if (upperArmL) upperArmL.rotation.z = 0.15 + Math.sin(t * 2) * 0.04;
        if (upperArmR) upperArmR.rotation.z = -0.15 - Math.sin(t * 2) * 0.04;
        if (forearmL) forearmL.rotation.x = -0.2 + Math.sin(t * 2) * 0.03;
        if (forearmR) forearmR.rotation.x = -0.2 + Math.sin(t * 2) * 0.03;
        if (thighL) thighL.rotation.x = 0;
        if (thighR) thighR.rotation.x = 0;
        break;
      }

      case 'walk': {
        // Dynamic cyber bipedal walk cycle
        const walkFreq = 4.2;
        const phase = t * walkFreq;
        if (hips) hips.position.y = 1.45 + Math.abs(Math.sin(phase)) * 0.06;
        if (spine) spine.rotation.y = Math.sin(phase) * 0.1;
        if (chest) chest.rotation.y = -Math.sin(phase) * 0.08;

        // Opposing arm swings
        if (upperArmL) upperArmL.rotation.x = Math.sin(phase) * 0.6;
        if (upperArmR) upperArmR.rotation.x = -Math.sin(phase) * 0.6;
        if (forearmL) forearmL.rotation.x = -0.3 + Math.max(0, -Math.sin(phase)) * 0.4;
        if (forearmR) forearmR.rotation.x = -0.3 + Math.max(0, Math.sin(phase)) * 0.4;

        // Legs swing in opposition
        if (thighL) thighL.rotation.x = -Math.sin(phase) * 0.65;
        if (thighR) thighR.rotation.x = Math.sin(phase) * 0.65;
        if (calfL) calfL.rotation.x = Math.max(0, Math.sin(phase)) * 0.75;
        if (calfR) calfR.rotation.x = Math.max(0, -Math.sin(phase)) * 0.75;
        break;
      }

      case 'combat': {
        // Mecha Battle Stance
        if (hips) {
          hips.position.y = 1.35;
          hips.rotation.y = 0.35;
        }
        if (spine) spine.rotation.x = 0.1;
        if (head) {
          head.rotation.y = -0.35;
          head.rotation.x = 0.08;
        }
        // Guard fists raised
        if (upperArmL) {
          upperArmL.rotation.x = -0.6 + Math.sin(t * 3) * 0.06;
          upperArmL.rotation.y = 0.3;
        }
        if (forearmL) forearmL.rotation.x = -1.2;
        if (upperArmR) {
          upperArmR.rotation.x = -0.9 + Math.cos(t * 3) * 0.08;
          upperArmR.rotation.y = -0.4;
        }
        if (forearmR) forearmR.rotation.x = -1.4;

        // Deep knee bend
        if (thighL) thighL.rotation.x = 0.35;
        if (calfL) calfL.rotation.x = -0.45;
        if (thighR) thighR.rotation.x = -0.3;
        if (calfR) calfR.rotation.x = 0.25;
        break;
      }

      case 'wave': {
        // Friendly Hero Wave
        if (hips) hips.position.y = 1.45 + Math.sin(t * 2) * 0.02;
        if (head) {
          head.rotation.y = -0.15 + Math.sin(t * 3) * 0.1;
          head.rotation.z = -0.05;
        }
        if (upperArmR) {
          upperArmR.rotation.z = -2.2;
          upperArmR.rotation.x = -0.1;
        }
        if (forearmR) {
          forearmR.rotation.z = Math.sin(t * 8) * 0.45;
        }
        if (upperArmL) upperArmL.rotation.z = 0.2;
        break;
      }

      case 'zen': {
        // Zero-G Levitation Pose
        const hover = Math.sin(t * 1.8) * 0.18;
        if (hips) {
          hips.position.y = 1.65 + hover;
          hips.rotation.x = Math.sin(t * 0.8) * 0.05;
        }
        if (upperArmL) {
          upperArmL.rotation.z = 0.85 + Math.sin(t * 1.5) * 0.08;
          upperArmL.rotation.x = 0.2;
        }
        if (upperArmR) {
          upperArmR.rotation.z = -0.85 - Math.sin(t * 1.5) * 0.08;
          upperArmR.rotation.x = 0.2;
        }
        if (forearmL) forearmL.rotation.y = 0.6;
        if (forearmR) forearmR.rotation.y = -0.6;
        if (thighL) {
          thighL.rotation.x = -0.6;
          thighL.rotation.z = 0.5;
        }
        if (calfL) calfL.rotation.x = 1.1;
        if (thighR) {
          thighR.rotation.x = -0.6;
          thighR.rotation.z = -0.5;
        }
        if (calfR) calfR.rotation.x = 1.1;
        break;
      }
    }

    this.updateSkeletonVisualizer();
  }
}
