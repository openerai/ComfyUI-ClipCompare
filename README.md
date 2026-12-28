# ComfyUI Clip Compare

워크플로우에서 업스케일, 색보정, 리터치 전후를 비교하는 ComfyUI 출력 노드입니다.

## 설치

`ComfyUI-ClipCompare` 폴더를 사용 중인 ComfyUI 빌드의 사용자 데이터 폴더 아래 `custom_nodes`에 복사하고 해당 빌드를 재시작합니다. Git을 쓴다면 그 빌드의 `custom_nodes` 폴더에서 아래 명령으로 설치할 수 있습니다.

```sh
git clone https://github.com/openerai/ComfyUI-ClipCompare.git
```

별도 Python 또는 npm 패키지 설치는 필요 없습니다. 비교 화면은 ComfyUI 프런트엔드의 DOM 위젯을 사용합니다. `VIDEO` API가 없는 코어에서는 이미지 비교 노드만 등록됩니다. GitHub에서 ZIP을 받았다면 압축을 풀고 `__init__.py`와 `web` 폴더가 있는 디렉터리를 `custom_nodes`에 넣으세요.

## 연결

| 노드 | 연결 |
| --- | --- |
| **Image Compare (Before / After)** | `before`와 `after`에 원본과 결과 `IMAGE`를 연결합니다. 같은 길이의 배치는 순서대로 비교하고 한쪽이 한 장이면 각 항목과 비교합니다. |
| **Load Video for Compare (MKV / MP4)** | MKV, MP4, MOV, M4V, WebM, AVI 파일을 `VIDEO`로 불러옵니다. 버튼으로 파일을 고르거나 노드 위로 끌어다 놓고, 출력을 **Video Compare**의 `before` 또는 `after`에 연결합니다. |
| **Video Compare (Before / After)** | 두 `VIDEO` 출력을 연결합니다. VideoHelperSuite 등에서 `IMAGE` 프레임 배치가 나오는 경우 각 배치를 기본 **Create Video** 노드에 연결하고 소스에 맞는 FPS를 지정합니다. |

실행하면 노드 안에 미리보기가 표시됩니다. `Wipe`는 화면 경계선 드래그로 원본과 결과를 바꿔 볼 수 있고 `Side by side`는 왼쪽에 원본, 오른쪽에 결과를 표시합니다. `Difference`는 화면에 정렬된 두 미리보기의 차이를 표시하며 슬라이더로 차이를 최대 16배 밝힐 수 있습니다.

휠로 두 미리보기를 함께 확대하고 드래그로 이동합니다. **100% (1:1)**을 누르면 픽셀 수가 더 많은 쪽의 미리보기 1픽셀이 화면의 물리 1픽셀에 맞춰지고 `Pixels`가 켜집니다. 이미지가 창보다 크면 중앙부터 표시됩니다. 해상도가 다른 입력은 종횡비를 유지하면서 같은 비교 영역에 정렬됩니다. `Fit`을 누르면 전체 이미지가 창에 맞춰집니다.

영상은 짧은 쪽의 길이까지 같은 시간축에서 무음으로 재생합니다. 프레임 이동 버튼은 원본 쪽 미리보기의 FPS를 기준으로 시간을 이동합니다. 가변 프레임레이트나 시작 지점이 서로 다른 영상에서는 타임라인으로 비교 위치를 확인하세요. 영상 미리보기는 H.264 MP4이므로 재인코딩된 경우 차이 모드에 압축 차이도 반영됩니다. 원본 픽셀을 비교하려면 동일 시점의 프레임을 `IMAGE`로 연결하세요.

미리보기는 ComfyUI의 임시 폴더에 저장됩니다. 재시작 후 미리보기를 다시 보려면 워크플로우를 실행합니다.

### MKV 파일

기본 **Load Video** 노드의 파일 선택 창은 WebM과 MP4만 표시하므로 MKV는 **Load Video for Compare**로 불러옵니다. 비교할 때 임시 H.264 MP4 미리보기로 변환되며 원본 MKV는 바뀌지 않습니다. 긴 영상은 변환에 시간이 걸릴 수 있습니다.

ComfyUI의 업로드 한도(기본 100MB)를 넘는 파일은 ComfyUI의 `input` 폴더에 직접 복사한 뒤 노드 목록을 새로고침(`R`)하면 선택할 수 있습니다. 한도는 실행 옵션 `--max-upload-size`로 늘릴 수도 있습니다.

## 호환성 문제 해결

| 증상 | 확인할 곳 |
| --- | --- |
| 노드가 검색되지 않음 | 현재 실행한 빌드의 `custom_nodes/ComfyUI-ClipCompare/__init__.py` 경로와 시작 로그의 커스텀 노드 로드 목록을 확인합니다. ZIP을 이중 폴더로 풀었거나 다른 빌드 폴더에 설치한 경우 경로를 바로잡고 재시작합니다. |
| 영상 노드만 검색되지 않음 | 코어에서 기본 `Create Video` 노드와 `VIDEO` 타입을 지원하는지 확인합니다. 영상 API가 없는 빌드에서는 동일 시점의 프레임을 이미지 비교로 연결하거나, Desktop의 해당 빌드 업데이트 기능을 사용합니다. |
| 노드가 검색되지만 비교 화면이 없음 | 전체 새로고침 후 워크플로우를 다시 실행합니다. 개발자 도구 콘솔에 `[Clip Compare]` 또는 `addDOMWidget` 오류가 있으면 해당 빌드와 함께 제공되는 프런트엔드 버전을 확인합니다. |
| 영상 미리보기 생성 또는 재생 실패 | 시작 로그나 실행 오류에서 H.264 인코딩 및 파일 형식 오류를 확인합니다. 폭과 높이가 홀수인 입력에서 인코더가 실패하면 짝수 크기로 맞춥니다. 비교 목적이라면 두 영상의 같은 시점에서 프레임을 추출해 이미지 노드로 비교할 수 있습니다. |
| 시작 중 `init() got an unexpected keyword argument 'simple_vram_headroom'` | 현재 빌드의 코어가 요구하는 `comfy-aimdo`와 실제 가상환경 버전을 대조합니다. 여러 Desktop 빌드가 한 가상환경을 공유하면 한 빌드의 패키지 설치가 다른 빌드의 의존성을 바꿀 수 있습니다. 해당 빌드의 복구 기능을 사용하거나 코어의 `requirements.txt`에 적힌 버전을 복원합니다. |

Windows에서 `comfy-aimdo` 버전을 확인하려면 실행 로그에 표시된 Python과 코어 경로를 아래 명령에 넣습니다. 두 명령 모두 설치 상태를 읽기만 합니다.

```powershell
& '<빌드가 사용하는 python.exe 경로>' -c 'import importlib.metadata as m; print(m.version("comfy-aimdo"))'
Select-String -LiteralPath '<현재 코어의 requirements.txt 경로>' -Pattern '^comfy-aimdo'
```

복구 후 다른 빌드에서만 문제가 재현된다면 각 빌드의 가상환경을 분리해 사용하세요. GitHub 이슈에는 ComfyUI 코어와 프런트엔드 버전, 입력 타입, 재현 순서, 오류 로그를 첨부해 주세요. 로그를 공유하기 전에 로컬 경로와 토큰을 가려 주세요.
