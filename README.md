# QuantDesk

在本机运行的中文量化研究工作台，面向长期、低频的投资研究和模拟训练。主要覆盖美股与 ETF，同时支持沪深代码、部分指数和跨资产技术分析。所有交易操作都在模拟环境中完成，未接入券商下单。

## 在 Windows 上启动

安装 Python 3.11 或更高版本，在 PowerShell 中运行以下命令。

```powershell
git clone https://github.com/AndyCycle/QuantDesk.git
cd QuantDesk
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe tools/research_server.py
```

打开 [量化工作台](http://127.0.0.1:9418/) 或 [经济问题研究台](http://127.0.0.1:9418/research.html)。在终端按 Ctrl+C 停止服务。下次可双击 `启动量化工作台.cmd` 在后台启动并打开浏览器。服务仅监听本机，请勿将端口公开到互联网。

## 从假设到复盘

| 环节 | 操作 |
| --- | --- |
| 宏观研究 | 选定观察截止日期，比较指标的历史分位、条件频率和回归情景，保存证据快照。统计关联不能单独识别因果关系。 |
| 估值 | 在给定折现率、分红和退出估值等前提下，反推现价隐含的增长率，再更换假设比较结果。 |
| 情景训练 | 为宏观冲击和资产敏感度设置权重，按月推进模拟路径，盲练后回放，拆解盈亏与回撤。预设参数仅用于教学。 |
| 技术追踪 | 增删跨资产自选，按日、周、月查看趋势、动能、波动、波浪候选和斐波那契投影。可自动取点或手选三点，记录确认与失效条件。康波工具用于探索长周期假设。 |
| 策略验证 | 对比低频策略历史表现，在模拟组合中练习调仓，定期复核原先的判断。 |

### 可选的自然语言分析

可使用已登录的 Codex CLI，或从经济问题研究台配置兼容的模型服务。自定义服务的密钥放在环境变量中，配置只填写变量名。手工分析工具可独立使用。调用模型时，问题、所选标的、相关上下文和计算结果会发送给选定的服务，请先核对内容和服务商的隐私政策。

例如，可以输入“用黄金周线画三点投影，结合 RSI 列出确认与失效条件”，再到技术追踪页核对锚点、周期和计算结果。

## 数据与隐私

- 仓库只分发源码、测试、依赖说明和许可证。内置代码目录、教学假设和合成测试输入用于运行程序。行情、财报和宏观序列在使用时向 Yahoo Finance、新浪财经、Stock Analysis 和 FRED 等来源请求。首次获取需要网络，数据可用性及使用条件以各来源为准。
- 行情缓存、研究快照、讨论和配置保存在本机 `data/`，报告导出到 `outputs/`。自选、训练与跟踪状态还会使用浏览器本地存储。更换浏览器或端口会切换存储空间。
- 提交改动前检查 `git diff --cached`。请勿将个人记录、原始数据、截图、密钥或模型输出放入代码、提交历史、Issue 或 PR。
- 估值依赖输入假设，回测与模拟结果无法保证未来收益。请核实数据时间、价格口径与关键参数。

## 开发与测试

后端位于 `tools/`，前端位于 `src/`，使用浏览器原生 JavaScript，无需前端构建。运行前端测试需另装 Node.js 20 或更高版本。

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests
node --test tests/pricing.test.cjs tests/scenario.test.cjs
```

## 许可

项目自有代码采用 [MIT 许可证](LICENSE)。随附的 [TradingView Lightweight Charts™](https://www.tradingview.com/) 由 TradingView, Inc. 版权所有，适用 [Apache 2.0 许可证](docs/lightweight-charts-LICENSE.txt)，详见 [NOTICE](docs/lightweight-charts-NOTICE.txt)。外部数据的使用权由各来源规定。
