# Agent 整理与导入知识库

登录 LearnOS，切到目标空间，打开「知识库 → Agent 接入」。为 Agent 创建令牌，并复制批量导入地址。令牌只显示一次，可在同一窗口撤销。所有者和编辑者可以签发令牌。移除成员会撤销该成员在该空间签发的全部令牌。

将令牌保存在调用端的 `LEARNOS_TOKEN` 环境变量中。将批量导入地址去掉末尾的 `/import`，作为 `SPACE_URL`。请求头使用 `Authorization: Bearer <令牌>`。该凭据仅限读写本空间资料和图片。账号、学习过程、AI 设置、成员管理和删除资料使用独立的浏览器会话权限。

## 批量导入

将下面的 JSON 保存为 `materials.json`。也可使用「知识库 → 批量导入」直接选择文件。

```json
{
  "items": [
    {
      "externalId": "math.9.functions.goals",
      "title": "二次函数单元目标",
      "type": "单元要求",
      "subject": "数学",
      "tags": ["二次函数"],
      "meta": {
        "教材": {"册": "九年级上", "页码": 34},
        "重点": "顶点式与一般式的转换",
        "难点": "利用图像判断参数"
      },
      "body": "结合图像理解 $y=a(x-h)^2+k$ 中参数的含义。"
    },
    {
      "externalId": "math.9.practice.06",
      "title": "读出顶点坐标",
      "type": "课后练习",
      "subject": "数学",
      "tags": ["二次函数"],
      "question": {
        "kind": "读图填空",
        "mode": "blanks",
        "level": "基础",
        "prompt": "写出图中抛物线顶点的横、纵坐标。",
        "blocks": [
          {"type": "graph", "expression": "(x-1)^2-4", "x": [-4,6], "y": [-6,6]}
        ],
        "answer": ["1","-4"],
        "solution": "抛物线的最低点为 $(1,-4)$。"
      }
    }
  ]
}
```

```sh
curl --fail-with-body "$SPACE_URL/import" \
  -H "Authorization: Bearer $LEARNOS_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @materials.json
```

返回 `{"items":[...]}`，每项包含 `id`、`revision`、`spaceId` 和毫秒时间戳 `createdAt`、`updatedAt`。每批 1–200 条，JSON 请求上限 32 MiB。任意条目失败会回滚整批。错误返回 HTTP 错误码和 `{"error":"说明"}`。

## 将教材、课标和例题放到学习地图

可直接批量导入 [高中函数专题示例](examples/roadmap.json)。其中的学习要求用于演示。整理正式教材时请保留版本、原文出处和页码。

建议每个学习要求、典型例题分别存一条资料。同一考点填写相同的 `subject` 和 `meta.roadmap.topic`。例如，以下对象可放在一条资料的 `meta.roadmap` 里。

```json
{
  "topic": "复合函数求值",
  "aliases": ["求复合函数的值"],
  "stage": "高中",
  "book": "高中函数专题",
  "chapter": "02 函数的复合",
  "goal": "按正确的复合顺序代入，并检查输入是否满足定义域要求。",
  "prerequisites": ["函数的定义域", {"topic": "代数式求值", "stage": "初中"}]
}
```

所有字段可选。未填主知识点时，依次尝试 `meta.知识点` 和第一个标签。其他标签可用于检索。整册书只有正文时，先按章节与考点拆分，也可让外部 Agent 整理后导入。地图不会自动把章节顺序、标签共现或正文里的每个术语解释成学习依赖。

- `book`、`chapter` 和 `stage` 可以自由命名。课标要求、重点、难点、解析和插图可按原格式留在资料中。用 `goal` 写本考点的要求摘要，点击地图里的资料可查看原文。
- 同学科、同册的章节按标题编号排序，支持「第十章 第三节」和「2.3」等写法。可以用数值 `meta.roadmap.chapterOrder` 替代标题编号，如给「绪论」填 `0`，同章取最小值。无编号且未指定顺序的章节排在后面。同序章节和章内知识点按资料初次出现的顺序排列，可用 `meta.order` 调整资料顺序。
- 细分考点可用 `parent` 填写同学科已有上位知识点的名称或别名。例如「二元化合物中未知元素化合价的计算」可以填 `"parent": "化合价的计算"`。上位点也可以在同一批资料中声明。缺少对应节点时暂不显示这层关系。上下位各自评估，子项成绩不计入上位点。
- 只在确有前置关系时填写 `prerequisites`。前置知识点可跨册、跨学段，也可尚无对应资料。其对象形式还支持 `aliases`。
- 同一空间、同一学科内，地图按名称合并考点。不同版本的同义名称可用 `aliases` 关联，明确的主知识点名称优先。不同能力请起不同名字，避免只写「计算」之类的宽泛名称。
- 导入资料可以设置教材目录、知识点层级和前置关系。Agent 令牌不能读取个人学习地图，也不能代学生写入成绩。

## 同步与修改

- `GET $SPACE_URL/materials` 返回空间资料数组，包括参考答案与版本号。
- `POST $SPACE_URL/materials` 接收单个资料对象。`POST $SPACE_URL/import` 接收一批。
- 为每份来源资料提供在空间内唯一、稳定的 `externalId`。内容相同可重复提交。内容有变动时，在每个对象中带上最近读取的 `revision`。无外部 ID 的新资料每次提交都会新增一份。
- `PUT $SPACE_URL/materials/{id}` 按 LearnOS ID 更新。提交**完整对象**及 `revision`，保留仍需使用的扩展字段和外部 ID。版本冲突返回 409，重新读取后合并修改。

## 图片

导入带图的 JSON 文件时，资料或题目的 `blocks` 中，`type: "image"` 的 `url` 可直接填写 `data:image/png;base64,…` 等图片数据。平台会在同一事务中保存图片并换成空间内的图片地址，供学生查看和 AI 读图。整批仍受 32 MiB 大小限制。

先上传 PNG、JPEG、WebP 或 GIF，单张最大 12 MiB。以下命令把当前目录的 `apparatus.png` 上传到目标空间。

```sh
node -e 'const data = require("node:fs").readFileSync("apparatus.png")
console.log(JSON.stringify({dataUrl:"data:image/png;base64," + data.toString("base64")}))' |
  curl --fail-with-body "$SPACE_URL/assets" \
    -H "Authorization: Bearer $LEARNOS_TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary @-
```

从响应读取 `url`，形式为 `/api/assets/{id}`。填入资料或题目的 `blocks`，例如 `{"type":"image","url":"/api/assets/{id}","alt":"实验装置图"}`，或使用 Markdown 图片语法。题目练习展示 `question.prompt` 和 `question.blocks`。图片属于上传时的空间，同一空间重复上传相同内容返回同一 URL。Agent 可携带令牌向 LearnOS 主机的该路径发送 GET 请求读取原图。

## 扩展格式

资料只要求 `title`。学科、标签和资料类型为自由文本。自定义字段可放在 `meta`，例如课程、章节、课标、资料来源或评分细则。`meta.order` 保留为数字，用于练习排序。带有 `question` 的资料会进入题库。`kind` 为自定义题型名称，`mode` 决定作答控件。`prompt` 为题干，`solution` 为解析。

| mode | 参考答案格式 |
| --- | --- |
| single | 大写字母，例如 `"B"`，同时提供 2–26 个按字母顺序排列的 `options` |
| multiple | 字母数组，例如 `["A","C"]`，`options` 同上 |
| blanks | 逐空排列的字符串数组 |
| text、ink | 文本或 Markdown，可以描述评分依据 |

需要核对推导或理由时，在题干中写明作答要求，并设 `question.requiresReasoning` 为 `true`。这类选择和填空题即使答案与参考答案一致，也需要核查过程。

Markdown 支持 `$...$` 和 `$$...$$`。常用内容块有 `markdown`（`text`）、`math`（`latex`）、`graph`（`expression` 或 `expressions`）、`image` 和 `svg`（`svg` 图形源码）。

- `graph` 用 `x` 作为自变量。支持 `pi`、`π`、`e`、四则运算、`^`、圆括号和函数 `sin cos tan asin acos atan sqrt cbrt abs ln log exp floor ceil round`。三角函数使用弧度，`log` 为常用对数。
- 函数图默认固定视口。用 `"x":[-6,6],"y":[-5,5]` 指定坐标范围，用 `"points":[{"label":"A","x":1,"y":2}]` 标注点。请在 `alt` 中描述解题所需的可见特征，避免写出待求结论。多条曲线按 `expressions` 的顺序从 1 编号。探究题可设置 `"interactive":true` 开启平移、缩放和取值。聚焦图像后可用方向键平移，也可输入横坐标并用上下键微调。
- `svg` 使用独立图形源码。渲染器保留形状、路径、分组、文字等元素，以及显式设置的填充、描边、变换等属性。外部引用、嵌入 HTML 和脚本会被移除。

自定义 `mode`、`question` 的额外字段以及带新 `type` 的内容块都可以导入。自定义交互块可提供稳定的 `id` 保存交互状态。控件与渲染器的注册方式见 [组件扩展](extensions.md)。
