# 发布检查与对应源码

常规开发和私有构建不会上传代码、变更 GitHub 可见性或自动生成下载包。未设置源码地址时，「账户菜单 → 关于与源代码」会明确显示尚未配置。仅显示联系提示不能替代需要提供的在线源码。面向用户发布时，使用下列任一方式提供当前版本源码。

## 发布前核对

1. 在准备发布的版本核对 `git status --short`、`git ls-files` 及实际归档清单。排除本机配置、密钥、令牌、数据库、个人资料、备份、签名文件和内部站点信息。若打算公开原仓库，还要单独检查历史、各分支与标签、Issue、附件、Actions 日志及发布产物。无历史源码包不改变原仓库的历史。
2. 复核第三方依赖、示例、截图、图标与插画的来源和再分发权限。确认新贡献按各自许可提供，标明修改日期，保留署名、许可和免责声明。检查原生客户端与网页的实际打包边界。
3. 从干净版本运行 `npm ci`、`npm test`、`npm run build`。检查 dist 中许可、第三方声明和隐私说明。验证访客作答、导入及目标设备上的「关于与源代码」链接。Docker 发行还需检查基础镜像中的第三方组件。
4. 对外开放前确认有可用的私下安全反馈渠道，补充运营者的联系方式、数据留存和删除流程。使用自有服务器的部署者负责自己的站点说明。

## 同站点提供源码包

在干净且已提交的源码根目录运行以下命令。先检查归档内容，再启动提供下载的站点。归档包含该提交的全部可导出文件，包括受版本控制的配置和文档。不要将工作目录直接打包。

```sh
test -z "$(git status --porcelain)" || exit 1
revision=$(git rev-parse HEAD)
npm ci && npm test &&
LEARNOS_SOURCE_URL=/learnos-source.tar.gz npm run build &&
git archive --format=tar.gz --prefix=learnos/ --output=dist/learnos-source.tar.gz "$revision" &&
tar -tzf dist/learnos-source.tar.gz
```

每次重建都会清空 dist，需重新生成匹配的包。也可用已核对的源码压缩包，在解压出的原始目录构建并把同一个包复制到 dist/learnos-source.tar.gz。部署时保留源包和对应构建的版本映射，留存历史版本，以便旧客户端仍能获取匹配源码。

## 外部托管或 Docker

设置构建环境变量 `LEARNOS_SOURCE_URL`，指向该版本完整源码的稳定 HTTPS 地址。可使用固定提交、不可变版本或对应下载包。地址会写入浏览器代码，不要放入凭据、临时签名或个人信息。普通 Node 构建时通过 shell 传入，Docker 构建时通过构建参数传入。下面的域名仅为示例，必须替换成用户实际可访问的地址。

```sh
export LEARNOS_SOURCE_URL=https://downloads.example.org/learnos/REPLACE_WITH_REVISION.tar.gz
npm run build
docker build --build-arg LEARNOS_SOURCE_URL -t local/learnos:latest .
```

Docker 使用同站点相对链接时，需由反向代理提供同一路径的源码包。默认 Docker 构建不会从本机复制 dist 或 Git 历史。构建参数不随运行时环境变化，改动后需重新构建。

## 验收

使用没有仓库权限的普通用户身份打开站点和源码链接，检查下载内容能否独立安装、构建和运行。核对必要的接口定义、数据库初始化、部署脚本和构建配置。确认没有把生产配置或用户数据包含在内。源包、镜像、站点和应用商店是不同的分发渠道，需要分别检查。详见[授权范围](../LICENSING.md)。
