import type * as THREE from 'three';
import { SettingsManager } from './SettingsManager';

export interface ActiveVFXCounts {
  slashArcs: number;
  sparks: number;
  decals: number;
  shockwaves: number;
  particles: number;
}

export interface FrameSample {
  frame: number;
  timestamp: number;
  frameTimeMs: number;
  cpuTimeMs: number;
  renderTimeMs: number;
  wallIntervalMs: number;
  fps: number;
  wallFps: number;
  event?: string;
  eventDetails?: Record<string, unknown>;
}

export interface ProfilerSnapshot {
  fps: number;
  avgFps: number;
  wallFps: number;
  avgWallFps: number;
  frameTimeMs: number;
  avgFrameTimeMs: number;
  onePercentLowFps: number;
  cpuTimeMs: number;
  renderTimeMs: number;
  spikeCount25ms: number;
  spikeCount33ms: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  activeCounts: ActiveVFXCounts;
  usedHeapMb: number | null;
  isRecording: boolean;
  recordedEventsCount: number;
}

export class PerformanceProfiler {
  private static instance: PerformanceProfiler | null = null;

  // Frame timing circular buffers (zero-shift fixed typed arrays)
  private readonly bufferSize = 180; // 3 seconds @ 60fps
  private readonly frameTimes = new Float64Array(180);
  private readonly wallIntervals = new Float64Array(180);
  private ringCount = 0;
  private ringIndex = 0;

  // Frame timestamps
  private frameCount = 0;
  private frameStartTime = 0;
  private updateEndTime = 0;
  private lastEndTime = 0;

  // Real-time snapshot metrics
  private currentFps = 60;
  private avgFps = 60;
  private currentWallFps = 60;
  private avgWallFps = 60;
  private currentFrameTimeMs = 16.6;
  private avgFrameTimeMs = 16.6;
  private currentCpuTimeMs = 0;
  private currentRenderTimeMs = 0;
  private currentOnePercentLowFps = 60;
  private spikeCount25ms = 0;
  private spikeCount33ms = 0;
  private readonly sortBuffer: number[] = [];

  // Renderer stats
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private lastGeometries = 0;
  private lastTextures = 0;
  private lastActiveCounts: ActiveVFXCounts = {
    slashArcs: 0,
    sparks: 0,
    decals: 0,
    shockwaves: 0,
    particles: 0,
  };

  // Recording & Events
  public isRecording = false;
  private recordedSamples: FrameSample[] = [];
  private pendingEvent: string | null = null;
  private pendingEventDetails?: Record<string, unknown>;

  public static getInstance(): PerformanceProfiler {
    if (!PerformanceProfiler.instance) {
      PerformanceProfiler.instance = new PerformanceProfiler();
    }
    return PerformanceProfiler.instance;
  }

  public beginFrame(): void {
    this.frameCount++;
    const now = performance.now();
    this.frameStartTime = now;
    // Reset updateEndTime so 0-substep frames record 0ms simulation CPU instead of stale timestamps
    this.updateEndTime = now;
  }

  public markUpdateEnd(): void {
    this.updateEndTime = performance.now();
  }

  /**
   * [Purpose]: Concludes frame telemetry sampling, recording CPU/render times, wall-clock FPS, 1% low FPS, and WebGL draw calls.
   * @condition Called at the very end of each animation loop frame after renderer.render completes.
   * @param renderer Optional WebGLRenderer for draw call inspection; activeCounts Optional VFX particle metrics.
   * @returns Void; records rolling buffer metrics, updates spike counters, and pushes data to telemetry overlay.
   */
  public endFrame(renderer?: THREE.WebGLRenderer, activeCounts?: ActiveVFXCounts): void {
    const now = performance.now();
    const start = this.frameStartTime > 0 ? this.frameStartTime : now;

    const totalFrameTime = Math.max(0.001, now - start);
    const cpuTime = Math.max(0, this.updateEndTime - start);
    const renderTime = Math.max(0, now - Math.max(start, this.updateEndTime));
    const wallInterval = this.lastEndTime > 0 ? Math.max(0.1, now - this.lastEndTime) : totalFrameTime;
    this.lastEndTime = now;

    this.currentFrameTimeMs = totalFrameTime;
    this.currentCpuTimeMs = cpuTime;
    this.currentRenderTimeMs = renderTime;
    this.currentFps = Math.min(999, Math.round(1000 / totalFrameTime));
    this.currentWallFps = Math.min(999, Math.round(1000 / wallInterval));

    // Maintain O(1) circular buffers
    this.frameTimes[this.ringIndex] = totalFrameTime;
    this.wallIntervals[this.ringIndex] = wallInterval;
    this.ringIndex = (this.ringIndex + 1) % this.bufferSize;
    if (this.ringCount < this.bufferSize) {
      this.ringCount++;
    }

    // Spike counters
    if (totalFrameTime > 25) {
      this.spikeCount25ms++;
    }
    if (totalFrameTime > 33.3) {
      this.spikeCount33ms++;
    }

    // Averages and 1% low calculations (calculated every 4 frames to avoid overhead)
    if (this.frameCount % 4 === 0 && this.ringCount > 0) {
      const len = this.ringCount;
      let sumWork = 0;
      let sumWall = 0;
      this.sortBuffer.length = len;
      for (let i = 0; i < len; i++) {
        const val = this.frameTimes[i];
        sumWork += val;
        sumWall += this.wallIntervals[i];
        this.sortBuffer[i] = val;
      }
      this.avgFrameTimeMs = sumWork / len;
      this.avgFps = Math.round(1000 / this.avgFrameTimeMs);
      this.avgWallFps = Math.min(999, Math.round(1000 / Math.max(0.1, sumWall / len)));

      // 1% Low: 99th percentile frame duration (in-place sort on reused scratch buffer)
      this.sortBuffer.sort((a, b) => a - b);
      const p99Index = Math.min(len - 1, Math.floor(len * 0.99));
      const p99Duration = this.sortBuffer[p99Index];
      this.currentOnePercentLowFps = Math.max(1, Math.round(1000 / Math.max(0.1, p99Duration)));
    }

    // Capture Three.js render metrics if renderer passed
    if (renderer) {
      this.lastDrawCalls = renderer.info.render.calls;
      this.lastTriangles = renderer.info.render.triangles;
      this.lastGeometries = renderer.info.memory.geometries;
      this.lastTextures = renderer.info.memory.textures;
    }

    if (activeCounts) {
      this.lastActiveCounts = activeCounts;
    }

    // If recording active, store sample
    if (this.isRecording) {
      const sample: FrameSample = {
        frame: this.frameCount,
        timestamp: now,
        frameTimeMs: totalFrameTime,
        cpuTimeMs: cpuTime,
        renderTimeMs: renderTime,
        wallIntervalMs: wallInterval,
        fps: this.currentFps,
        wallFps: this.currentWallFps,
      };

      if (this.pendingEvent) {
        sample.event = this.pendingEvent;
        sample.eventDetails = this.pendingEventDetails;
        this.pendingEvent = null;
        this.pendingEventDetails = undefined;
      }

      this.recordedSamples.push(sample);
      // Cap at 3600 frames (~1 minute)
      if (this.recordedSamples.length > 3600) {
        this.recordedSamples.shift();
      }
    } else {
      this.pendingEvent = null;
      this.pendingEventDetails = undefined;
    }
  }

  public markCombatEvent(eventName: string, details?: Record<string, unknown>): void {
    this.pendingEvent = eventName;
    this.pendingEventDetails = details;
  }

  public startRecording(): void {
    this.isRecording = true;
    this.recordedSamples = [];
    this.spikeCount25ms = 0;
    this.spikeCount33ms = 0;
    this.markCombatEvent('RECORDING_STARTED');
  }

  public stopRecording(): void {
    this.isRecording = false;
    this.markCombatEvent('RECORDING_STOPPED');
  }

  public clearStats(): void {
    this.spikeCount25ms = 0;
    this.spikeCount33ms = 0;
    this.ringCount = 0;
    this.ringIndex = 0;
    this.sortBuffer.length = 0;
    this.recordedSamples = [];
  }

  public getSnapshot(): ProfilerSnapshot {
    let usedHeapMb: number | null = null;
    if (typeof performance !== 'undefined' && (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory) {
      const bytes = (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize;
      usedHeapMb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
    }

    let recordedEventsCount = 0;
    for (let i = 0; i < this.recordedSamples.length; i++) {
      if (this.recordedSamples[i].event) recordedEventsCount++;
    }

    return {
      fps: this.currentFps,
      avgFps: this.avgFps,
      wallFps: this.currentWallFps,
      avgWallFps: this.avgWallFps,
      frameTimeMs: Math.round(this.currentFrameTimeMs * 10) / 10,
      avgFrameTimeMs: Math.round(this.avgFrameTimeMs * 10) / 10,
      onePercentLowFps: this.currentOnePercentLowFps,
      cpuTimeMs: Math.round(this.currentCpuTimeMs * 100) / 100,
      renderTimeMs: Math.round(this.currentRenderTimeMs * 100) / 100,
      spikeCount25ms: this.spikeCount25ms,
      spikeCount33ms: this.spikeCount33ms,
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      geometries: this.lastGeometries,
      textures: this.lastTextures,
      activeCounts: this.lastActiveCounts,
      usedHeapMb,
      isRecording: this.isRecording,
      recordedEventsCount,
    };
  }

  public exportReportJSON(): string {
    const settings = SettingsManager.getInstance().data;
    const events = this.recordedSamples.filter((s) => s.event);

    const report = {
      title: 'Ashen Souls Combat Performance Diagnostic Report',
      generatedAt: new Date().toISOString(),
      summary: {
        totalRecordedFrames: this.recordedSamples.length,
        averageFps: this.avgFps,
        averageWallFps: this.avgWallFps,
        onePercentLowFps: this.currentOnePercentLowFps,
        spikesOver25ms: this.spikeCount25ms,
        spikesOver33ms: this.spikeCount33ms,
        drawCalls: this.lastDrawCalls,
        triangles: this.lastTriangles,
        activeSettings: settings,
      },
      events: events.map((e) => ({
        frame: e.frame,
        event: e.event,
        frameTimeMs: e.frameTimeMs,
        cpuTimeMs: e.cpuTimeMs,
        renderTimeMs: e.renderTimeMs,
        wallFps: e.wallFps,
        details: e.eventDetails,
      })),
      recentSamples: this.recordedSamples.slice(-120),
    };

    return JSON.stringify(report, null, 2);
  }
}
