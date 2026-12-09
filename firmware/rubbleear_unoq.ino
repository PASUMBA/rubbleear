/*
 * RubbleEar - High-Precision Arduino UNO Q 4-Microphone Acoustic Firmware (v2.1)
 *
 * Hardware Connections:
 *   M1 (Top-Left  / NW) -> A0
 *   M2 (Top-Right / NE) -> A1
 *   M3 (Bot-Left  / SW) -> A2
 *   M4 (Bot-Right / SE) -> A3
 *   Common GND & regulated 3.3V supply from external DC-DC buck converter.
 *   IMPORTANT: Power Arduino UNO Q through its supported power input (USB/VIN),
 *              NOT via its 3.3V rail.
 *
 * Precision Improvements (v2.1):
 *   - 12-bit ADC resolution (0..4095) when supported by board (4x finer granularity)
 *   - Per-channel 250-sample DC-bias & ambient sigma calibration at startup
 *   - 3-sample median filter per channel to reject breadboard/power-rail spikes
 *   - True RMS energy + Peak deviation + Zero-Crossing Rate (ZCR) per 40ms window (25 Hz)
 *   - 2-sample debounced microsecond onset timestamps (onsetUs) for TDOA cues
 */

const uint8_t MIC_PINS[4] = { A0, A1, A2, A3 };
const char* MIC_NAMES[4] = { "M1", "M2", "M3", "M4" };
const unsigned long WINDOW_MS = 40; // 25 Hz precision telemetry frame
const int ADC_BITS = 12;

float dcBias[4] = { 2048.0f, 2048.0f, 2048.0f, 2048.0f };
float noiseSigma[4] = { 12.0f, 12.0f, 12.0f, 12.0f };
int prevSample[4][2] = { {0, 0}, {0, 0}, {0, 0}, {0, 0} };

// 3-sample median filter to reject single-sample electrical spikes
inline int median3(int a, int b, int c) {
  if (a > b) { int t = a; a = b; b = t; }
  if (b > c) { int t = b; b = c; c = t; }
  if (a > b) { int t = a; a = b; b = t; }
  return b;
}

void calibrateChannels() {
  const int N = 250;
  double sum[4] = { 0, 0, 0, 0 };
  double sumSq[4] = { 0, 0, 0, 0 };

  for (int s = 0; s < N; s++) {
    for (int i = 0; i < 4; i++) {
      int v = analogRead(MIC_PINS[i]);
      sum[i] += v;
      sumSq[i] += (double)v * (double)v;
      prevSample[i][0] = v;
      prevSample[i][1] = v;
    }
    delay(2);
  }

  for (int i = 0; i < 4; i++) {
    dcBias[i] = (float)(sum[i] / N);
    double var = (sumSq[i] / N) - ((double)dcBias[i] * (double)dcBias[i]);
    noiseSigma[i] = (float)sqrt(var > 4.0 ? var : 4.0);
  }
}

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 2000) {}

#if defined(ARDUINO_ARCH_RENESAS) || defined(ARDUINO_ARCH_SAMD) || defined(ARDUINO_ARCH_ESP32) || defined(ARDUINO_ARCH_STM32) || defined(ARDUINO_ARCH_ZEPHYR)
  analogReadResolution(ADC_BITS);
#endif

  calibrateChannels();
}

void loop() {
  unsigned long startMs = millis();
  unsigned long startUs = micros();

  int peakDev[4] = { 0, 0, 0, 0 };
  double sumSq[4] = { 0, 0, 0, 0 };
  int zcrCount[4] = { 0, 0, 0, 0 };
  int prevSign[4] = { 0, 0, 0, 0 };
  long onsetUs[4] = { -1, -1, -1, -1 };
  uint8_t onsetHits[4] = { 0, 0, 0, 0 };
  unsigned long sampleCount = 0;

  while (millis() - startMs < WINDOW_MS) {
    unsigned long nowUs = micros() - startUs;
    sampleCount++;

    for (int i = 0; i < 4; i++) {
      int raw = analogRead(MIC_PINS[i]);
      int filt = median3(prevSample[i][0], prevSample[i][1], raw);
      prevSample[i][0] = prevSample[i][1];
      prevSample[i][1] = raw;

      float centered = (float)filt - dcBias[i];
      int absDev = (int)fabs(centered);

      if (absDev > peakDev[i]) peakDev[i] = absDev;
      sumSq[i] += (double)centered * (double)centered;

      int sign = (centered > noiseSigma[i] * 0.75f) ? 1 : (centered < -noiseSigma[i] * 0.75f ? -1 : 0);
      if (sign != 0 && prevSign[i] != 0 && sign != prevSign[i]) {
        zcrCount[i]++;
      }
      if (sign != 0) prevSign[i] = sign;

      // 2-sample debounced onset trigger above 4*sigma
      float trig = noiseSigma[i] * 4.0f + 18.0f;
      if (onsetUs[i] < 0) {
        if (absDev > trig) {
          onsetHits[i]++;
          if (onsetHits[i] >= 2) onsetUs[i] = (long)nowUs;
        } else {
          onsetHits[i] = 0;
        }
      }

      // Very slow DC-offset drift tracking
      dcBias[i] = dcBias[i] * 0.9992f + (float)filt * 0.0008f;
    }
  }

  int rmsVal[4];
  for (int i = 0; i < 4; i++) {
    rmsVal[i] = sampleCount > 0 ? (int)sqrt(sumSq[i] / sampleCount) : 0;
  }

  // Stream precision JSON packet
  Serial.print("{\"timestamp\":"); Serial.print(millis());
  Serial.print(",\"adcBits\":"); Serial.print(ADC_BITS);
  for (int i = 0; i < 4; i++) {
    Serial.print(",\""); Serial.print(MIC_NAMES[i]); Serial.print("\":");
    Serial.print(peakDev[i]);
  }
  Serial.print(",\"rms\":{");
  for (int i = 0; i < 4; i++) {
    if (i > 0) Serial.print(",");
    Serial.print("\""); Serial.print(MIC_NAMES[i]); Serial.print("\":");
    Serial.print(rmsVal[i]);
  }
  Serial.print("},\"zcr\":{");
  for (int i = 0; i < 4; i++) {
    if (i > 0) Serial.print(",");
    Serial.print("\""); Serial.print(MIC_NAMES[i]); Serial.print("\":");
    Serial.print(zcrCount[i]);
  }
  Serial.print("},\"onsetUs\":{");
  bool first = true;
  for (int i = 0; i < 4; i++) {
    if (onsetUs[i] >= 0) {
      if (!first) Serial.print(",");
      Serial.print("\""); Serial.print(MIC_NAMES[i]); Serial.print("\":");
      Serial.print(onsetUs[i]);
      first = false;
    }
  }
  Serial.println("}}");
}
