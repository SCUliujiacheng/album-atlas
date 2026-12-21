# Third-party assets

## Image embeddings

photos helper bundles Google's ImageNet-trained MobileNet V2 1.0, 224 × 224 feature-vector graph, TensorFlow.js edition, version 1. Its output is a 1,280-dimensional feature vector. The graph and all three weight shards are unmodified. photos helper performs local preprocessing, similarity scoring, abstention and clustering. The runtime is TensorFlow.js 4.22.0, using the upstream `dist/tf.es2017.min.js` bundle. Both distributions use Apache License 2.0. Their license text is bundled alongside the assets. [Google model card](https://www.kaggle.com/models/google/mobilenet-v2/tfJs/100-224-feature-vector/1) · [Model archive](https://www.kaggle.com/api/v1/models/google/mobilenet-v2/tfJs/100-224-feature-vector/1/download) · [TensorFlow.js release](https://github.com/tensorflow/tfjs/releases/tag/tfjs-v4.22.0) · [Runtime package](https://registry.npmjs.org/@tensorflow/tfjs/-/tfjs-4.22.0.tgz) · [Apache License 2.0](vendor/APACHE-2.0.txt)

| Asset | Bytes | SHA-256 |
| --- | ---: | --- |
| `vendor/mobilenet/model.json` | 84,896 | `ecc27abdb8a229d3d26aed981164acbe4a3307ad906a57c81a0f196086f63d3c` |
| `vendor/mobilenet/group1-shard1of3.bin` | 4,194,304 | `4b4a2c2b6b39ffd895e73ce9bf83139bacd8fab81ddfd5878ac05f47109b11e7` |
| `vendor/mobilenet/group1-shard2of3.bin` | 4,194,304 | `8cb61cedfc032bdb0d3137487ded7bcd5d08b2c96e838804e1a42bde8b421e67` |
| `vendor/mobilenet/group1-shard3of3.bin` | 438,664 | `a6a78bd9318835b28cfb8abcdc2d092380ac7cbfcbdf201334bbd330ff7cccd1` |
| `vendor/tfjs/tf.es2017.min.js` | 1,105,894 | `a1f9e32fd9b373cf394905050cf0c8c66238b34925846c065db00d2a34d1c040` |

## Android vision encoders

The Android build uses two quantized ONNX vision models locally. It uses the CLIP image embedding and the DINOv2 class token and mean of 256 patch tokens from a 224 × 224 center crop. The downloaded weights are packaged unchanged. No text encoder or tokenizer is required.

**CLIP.** [Xenova/clip-vit-base-patch32](https://huggingface.co/Xenova/clip-vit-base-patch32/blob/6b7c523703ae26e39be4b03774966f8571c7f523/README.md) is an ONNX conversion of [OpenAI CLIP ViT-B/32](https://huggingface.co/openai/clip-vit-base-patch32). The upstream conversion lists the MIT license. The [original CLIP license](https://github.com/openai/CLIP/blob/b1c4b6be5871f1b94359ba55901627f29ecc9ae9/LICENSE) is included in [OpenAI-CLIP.txt](android/app/src/main/assets/licenses/OpenAI-CLIP.txt).

**DINOv2.** [Xenova/dinov2-small](https://huggingface.co/Xenova/dinov2-small/blob/c2bb04a51fab207c420665f1946016107bffc701/README.md) identifies [Meta's facebook/dinov2-small](https://huggingface.co/facebook/dinov2-small) as its base model. The base model is licensed under Apache 2.0. The conversion card lists no separate license. The [upstream license](https://github.com/facebookresearch/dinov2/blob/81b2b6419385a321287de91e00282ef7cbd26f94/LICENSE) is included in [DINOv2.txt](android/app/src/main/assets/licenses/DINOv2.txt).

| Pinned build input | Bytes | SHA-256 |
| --- | ---: | --- |
| [`onnx/vision_model_quantized.onnx`](https://huggingface.co/Xenova/clip-vit-base-patch32/blob/6ef1ebc8b0766a7a8d11b146462c99cdf74dd22d/onnx/vision_model_quantized.onnx) | 89,117,001 | `583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299` |
| [`onnx/model_quantized.onnx`](https://huggingface.co/Xenova/dinov2-small/blob/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx) as `dinov2-small.onnx` | 24,451,943 | `3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917` |

The upstream processors specify RGB, bicubic resizing by the short edge, a 224 × 224 center crop and rescaling by 1/255.

| Processor | Short edge | RGB means | RGB standard deviations |
| --- | ---: | --- | --- |
| [CLIP](https://huggingface.co/Xenova/clip-vit-base-patch32/blob/6ef1ebc8b0766a7a8d11b146462c99cdf74dd22d/preprocessor_config.json) | 224 | `[0.48145466, 0.4578275, 0.40821073]` | `[0.26862954, 0.26130258, 0.27577711]` |
| [DINOv2](https://huggingface.co/Xenova/dinov2-small/blob/c2bb04a51fab207c420665f1946016107bffc701/preprocessor_config.json) | 256 | `[0.485, 0.456, 0.406]` | `[0.229, 0.224, 0.225]` |

From the project root, run `python3 scripts/prepare-android-model.py` before Gradle. This build step fetches the pinned weights from Hugging Face into `android/model/`. It verifies each size and digest and reuses verified files. The Android package stores the two files under `assets/`. Supplying either source flag disables all downloads, so provide both files unless one is already cached.

```sh
python3 scripts/prepare-android-model.py --source /path/to/vision_model_quantized.onnx --dino-source /path/to/model_quantized.onnx
```

The native runtime is [Microsoft ONNX Runtime Android 1.24.3](https://central.sonatype.com/artifact/com.microsoft.onnxruntime/onnxruntime-android/1.24.3), distributed under the [MIT license](https://github.com/microsoft/onnxruntime/blob/v1.24.3/LICENSE). The Android package includes [ONNX-Runtime.txt](android/app/src/main/assets/licenses/ONNX-Runtime.txt) and [ONNX-Runtime-ThirdPartyNotices.txt](android/app/src/main/assets/licenses/ONNX-Runtime-ThirdPartyNotices.txt) from the [upstream release](https://github.com/microsoft/onnxruntime/blob/v1.24.3/ThirdPartyNotices.txt).

## Photo metadata, export and sample images

The EXIF reader is exifr by Mike Kovařík, distributed under the MIT License. ZIP export uses fflate by Arjun Barrett, distributed under the MIT License. The twelve demonstration photos have individual source, creator and license credits. [exifr license](vendor/exifr.LICENSE) · [fflate license](vendor/fflate.LICENSE) · [Photo credits](assets/DEMO-CREDITS.md)
