<template>
  <div class="page-container public-checkin-page">
    <section class="checkin-panel">
      <div class="panel-toolbar">
        <div class="toolbar-left">
          <n-button class="btn-add" type="primary" @click="openCreateModal">添加账号</n-button>
          <span class="toolbar-divider"></span>
          <n-button class="btn-checkin" type="success" :loading="globalBusy === 'checkin'" :disabled="!hasAccounts || Boolean(globalBusy)" @click="runAllCheckin">
            全部签到
          </n-button>
          <n-button class="btn-soft" :loading="globalBusy === 'balance'" :disabled="!hasAccounts || Boolean(globalBusy)" @click="refreshAllBalances">
            刷新全部余额
          </n-button>
        </div>
        <div class="toolbar-right">
          <n-button class="btn-outline" @click="openLogModal">签到日志</n-button>
          <n-button class="btn-outline" @click="openSettingsModal">调度设置</n-button>
        </div>
      </div>

      <div class="accounts-table-wrap">
        <table class="accounts-table">
          <colgroup>
            <col class="col-account" />
            <col class="col-asset" />
            <col class="col-switch" />
            <col class="col-status" />
            <col class="col-notice" />
            <col class="col-actions" />
        </colgroup>
        <thead>
          <tr>
            <th>账号信息</th>
            <th>额度 / 资产</th>
            <th>自动签到</th>
            <th>运行状态</th>
            <th>公告 / 链接</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="initialTableLoading">
            <td colspan="6">
              <div class="table-empty">加载中...</div>
            </td>
          </tr>
          <tr v-else-if="!accountRows.length">
            <td colspan="6">
              <div class="table-empty">暂无账号</div>
            </td>
          </tr>
          <template v-for="row in pagedAccountRows" v-else :key="row.key">
            <tr v-if="row.kind === 'pokemon'">
              <td>
                <div class="account-cell">
                  <span class="row-avatar is-pokemon">PK</span>
                  <span class="account-info">
                    <span class="account-name">宝可梦套餐</span>
                    <span class="account-sub">会员续费入口</span>
                  </span>
                </div>
              </td>
              <td><span class="cell-empty">—</span></td>
              <td><span class="cell-empty">—</span></td>
              <td><span class="cell-empty">—</span></td>
              <td><span class="cell-empty">—</span></td>
              <td>
                <div class="action-group">
                  <n-button class="row-btn" size="small" @click="openPokemonModal">续费</n-button>
                </div>
              </td>
            </tr>

            <tr v-else-if="row.kind === 'glados'">
              <td>
                <div class="account-cell">
                  <span class="row-avatar is-glados">GL</span>
                  <span class="account-info">
                    <a
                      class="account-name account-name--link"
                      href="https://glados.cloud"
                      target="_blank"
                      rel="noopener noreferrer"
                      title="https://glados.cloud"
                    >{{ row.account.label }}</a>
                    <span class="account-sub" :title="gladosExpiryTitle(row.account)">{{ gladosLeftDaysText(row.account) }}</span>
                  </span>
                </div>
              </td>
              <td>
                <div class="asset-cell">
                  <span class="asset-main">
                    <strong>{{ row.account.points != null ? row.account.points : '—' }}</strong>
                    <span class="asset-unit">积分</span>
                    <span
                      v-if="row.account.todayRewardPoints != null && row.account.todayRewardPoints > 0"
                      class="asset-delta is-up"
                      title="今日签到获得"
                    >+{{ row.account.todayRewardPoints }}</span>
                  </span>
                  <span class="asset-sub" title="本月已用流量 / 套餐额度">{{ gladosTrafficText(row.account) }}</span>
                </div>
              </td>
              <td>
                <span
                  class="status-badge"
                  :class="row.account.checkinEnabled ? 'is-success' : 'is-muted'"
                  title="如需修改自动签到，请进入编辑账号"
                >
                  <span class="dot"></span>{{ row.account.checkinEnabled ? '开启' : '关闭' }}
                </span>
              </td>
              <td>
                <div class="status-cell">
                  <span class="status-badge" :class="healthBadgeClass(gladosHealthState(row.account))">
                    <span class="dot"></span>{{ gladosHealthLabel(row.account) }}
                  </span>
                  <span
                    v-if="row.account.status === 'error' && gladosHealthMessage(row.account) !== '-'"
                    class="tip-icon"
                    :title="gladosHealthMessage(row.account)"
                    aria-hidden="true"
                  >!</span>
                </div>
              </td>
              <td>
                <button
                  v-if="row.account.subscriptionUrl"
                  type="button"
                  class="link-copy-btn"
                  :title="row.account.subscriptionUrl"
                  @click="copyGladosSubscription(row.account)"
                >
                  <LinkGlyph />
                  <span>复制链接</span>
                </button>
                <span v-else class="cell-empty">—</span>
              </td>
              <td>
                <div class="action-group">
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': gladosBusyIs(row.account, 'test') }"
                    size="small"
                    :loading="gladosBusyIs(row.account, 'test')"
                    :disabled="gladosBusyIs(row.account, 'any')"
                    @click="testGladosRow(row.account)"
                  >
                    <span class="row-btn-label">检测</span>
                  </n-button>
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': gladosBusyIs(row.account, 'checkin') }"
                    size="small"
                    :loading="gladosBusyIs(row.account, 'checkin')"
                    :disabled="gladosBusyIs(row.account, 'any')"
                    @click="runGladosAccountCheckin(row.account)"
                  >
                    <span class="row-btn-label">签到</span>
                  </n-button>
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': gladosBusyIs(row.account, 'balance') }"
                    size="small"
                    :loading="gladosBusyIs(row.account, 'balance')"
                    :disabled="gladosBusyIs(row.account, 'any')"
                    @click="refreshGladosAccountBalance(row.account)"
                  >
                    <span class="row-btn-label">余额</span>
                  </n-button>
                  <n-button class="row-btn" size="small" :disabled="gladosBusyIs(row.account, 'any')" @click="openEditGladosModal(row.account)">编辑</n-button>
                  <n-button class="row-btn is-danger" size="small" :disabled="gladosBusyIs(row.account, 'any')" @click="confirmDeleteGlados(row.account)">删除</n-button>
                </div>
              </td>
            </tr>

            <tr v-else-if="row.kind === 'dian115'">
              <td>
                <div class="account-cell">
                  <span class="row-avatar is-dian115">D1</span>
                  <span class="account-info">
                    <a
                      class="account-name account-name--link"
                      href="https://m.dian115.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      title="https://m.dian115.com"
                    >{{ row.account.label }}</a>
                    <span class="account-sub" :title="dian115HealthMessage(row.account)">
                      {{ row.account.checkinMode === 'lucky' ? '运气签到' : '普通签到' }}
                    </span>
                  </span>
                </div>
              </td>
              <td>
                <div class="asset-cell">
                  <span class="asset-main">
                    <strong>{{ row.account.points != null ? row.account.points : '—' }}</strong>
                    <span class="asset-unit">积分</span>
                    <span
                      v-if="row.account.todayRewardPoints != null"
                      class="asset-delta"
                      :class="row.account.todayRewardPoints > 0 ? 'is-up' : row.account.todayRewardPoints < 0 ? 'is-down' : ''"
                      title="今日签到获得"
                    >{{ row.account.todayRewardPoints > 0 ? '+' : '' }}{{ row.account.todayRewardPoints }}</span>
                  </span>
                  <span v-if="row.account.wheelToday" class="asset-sub" :title="row.account.wheelToday.result?.note">
                    转盘 {{ row.account.wheelToday.result?.net != null ? (row.account.wheelToday.result.net > 0 ? '+' : '') + row.account.wheelToday.result.net : row.account.wheelToday.state === 'confirmed' ? (row.account.wheelToday.result?.success ? '已完成' : '失败') : '待确认' }}
                  </span>
                </div>
              </td>
              <td>
                <span
                  class="status-badge"
                  :class="row.account.checkinEnabled ? 'is-success' : 'is-muted'"
                  title="如需修改自动签到，请进入编辑账号"
                >
                  <span class="dot"></span>{{ row.account.checkinEnabled ? '开启' : '关闭' }}
                </span>
              </td>
              <td>
                <div class="status-cell">
                  <span class="status-badge" :class="healthBadgeClass(dian115HealthState(row.account))">
                    <span class="dot"></span>{{ dian115HealthLabel(row.account) }}
                  </span>
                  <span
                    v-if="row.account.status === 'error' && dian115HealthMessage(row.account) !== '-'"
                    class="tip-icon"
                    :title="dian115HealthMessage(row.account)"
                    aria-hidden="true"
                  >!</span>
                </div>
              </td>
              <td><span class="cell-empty">—</span></td>
              <td>
                <div class="action-group">
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': dian115BusyIs(row.account, 'test') }"
                    size="small"
                    :loading="dian115BusyIs(row.account, 'test')"
                    :disabled="dian115BusyIs(row.account, 'any')"
                    @click="testDian115Row(row.account)"
                  >
                    <span class="row-btn-label">检测</span>
                  </n-button>
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': dian115BusyIs(row.account, 'checkin') }"
                    size="small"
                    :loading="dian115BusyIs(row.account, 'checkin')"
                    :disabled="dian115BusyIs(row.account, 'any')"
                    @click="runDian115AccountCheckin(row.account)"
                  >
                    <span class="row-btn-label">签到</span>
                  </n-button>
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': dian115BusyIs(row.account, 'balance') }"
                    size="small"
                    :loading="dian115BusyIs(row.account, 'balance')"
                    :disabled="dian115BusyIs(row.account, 'any')"
                    @click="refreshDian115AccountBalance(row.account)"
                  >
                    <span class="row-btn-label">余额</span>
                  </n-button>
                  <n-button class="row-btn" size="small" :disabled="dian115BusyIs(row.account, 'any')" @click="openEditDian115Modal(row.account)">编辑</n-button>
                  <n-button class="row-btn is-danger" size="small" :disabled="dian115BusyIs(row.account, 'any')" @click="confirmDeleteDian115(row.account)">删除</n-button>
                </div>
              </td>
            </tr>

            <tr v-else>
              <td>
                <div class="account-cell">
                  <span class="row-avatar">{{ accountAvatarText(row.account.site.name) }}</span>
                  <span class="account-info">
                    <a
                      class="account-name account-name--link"
                      :href="row.account.site.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      :title="row.account.site.url"
                    >{{ row.account.site.name }}</a>
                    <span class="account-sub" :title="row.account.site.url">{{ siteHostLabel(row.account.site.url) }}<span v-if="row.account.anyRouterMode" class="any-mode-badge">{{ row.account.anyRouterMode === 'checkin' ? '新版签到' : '登录访问' }}</span></span>
                  </span>
                </div>
              </td>
              <td>
                <div class="asset-cell">
                  <span class="asset-main">
                    <strong :title="formatMoney(row.account.balance)">{{ formatCompactMoney(row.account.balance) }}</strong>
                    <span
                      v-if="hasDailyBalanceDisplay(row.account)"
                      class="asset-delta"
                      :class="dailyBalanceDisplayClass(row.account)"
                      :title="dailyBalanceDisplayTitle(row.account)"
                    >{{ formatDailyBalanceDisplay(row.account) }}</span>
                  </span>
                </div>
              </td>
              <td>
                <span
                  class="status-badge"
                  :class="row.account.checkinEnabled ? 'is-success' : 'is-muted'"
                  title="如需修改自动签到，请进入编辑账号"
                >
                  <span class="dot"></span>{{ row.account.checkinEnabled ? '开启' : '关闭' }}
                </span>
              </td>
              <td>
                <div class="status-cell">
                  <span class="status-badge" :class="healthBadgeClass(row.account.healthState)">
                    <span class="dot"></span>{{ healthLabel(row.account.healthState) }}
                  </span>
                  <span
                    v-if="row.account.healthState !== 'normal' && row.account.healthMessage"
                    class="tip-icon"
                    :title="row.account.healthMessage + (row.account.useProxy ? ' · 本地代理' : '')"
                    aria-hidden="true"
                  >!</span>
                </div>
              </td>
              <td>
                <button
                  type="button"
                  class="notice-btn"
                  :class="{ 'has-unread': row.account.announcementUnreadCount > 0 }"
                  :disabled="isAccountBusy(row.account.id)"
                  :aria-label="`查看 ${row.account.site.name} 的公告`"
                  @click="openAnnouncementsModal(row.account)"
                >
                  <MegaphoneGlyph />
                  <span>{{ row.account.announcementUnreadCount > 0 ? `新公告 (${formatAnnouncementUnreadCount(row.account.announcementUnreadCount)})` : '查看公告' }}</span>
                </button>
              </td>
              <td>
                <div class="action-group">
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': isAccountActionLoading(row.account.id, 'test') }"
                    size="small"
                    :loading="isAccountActionLoading(row.account.id, 'test')"
                    :disabled="isAccountBusy(row.account.id)"
                    @click="testAccount(row.account.id)"
                  >
                    <span class="row-btn-label">检测</span>
                  </n-button>
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': isAccountActionLoading(row.account.id, 'checkin') }"
                    size="small"
                    :loading="isAccountActionLoading(row.account.id, 'checkin')"
                    :disabled="isAccountBusy(row.account.id)"
                    @click="runAccountCheckin(row.account.id)"
                  >
                    <span class="row-btn-label">签到</span>
                  </n-button>
                  <n-button
                    class="row-btn"
                    :class="{ 'is-loading-pretty': isAccountActionLoading(row.account.id, 'balance') }"
                    size="small"
                    :loading="isAccountActionLoading(row.account.id, 'balance')"
                    :disabled="isAccountBusy(row.account.id)"
                    @click="refreshAccountBalance(row.account.id)"
                  >
                    <span class="row-btn-label">余额</span>
                  </n-button>
                  <n-button class="row-btn" size="small" :disabled="isAccountBusy(row.account.id)" @click="openEditModal(row.account)">编辑</n-button>
                  <n-button class="row-btn is-danger" size="small" :disabled="isAccountBusy(row.account.id)" @click="confirmDelete(row.account)">删除</n-button>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
        </table>
      </div>
      <div class="accounts-pagination">
        <n-pagination :page="accountPage" :page-count="accountPageCount" @update:page="setAccountPage" />
      </div>
    </section>

    <n-modal
      v-model:show="accountModalVisible"
      preset="card"
      class="public-checkin-modal account-modal"
      :class="{ 'is-pokemon-modal': accountKind === 'pokemon' }"
      :style="{ width: accountKind === 'pokemon' ? 'min(1180px, 96vw)' : 'min(720px, 94vw)', borderRadius: '12px' }"
      content-style="max-height: calc(100vh - 150px); overflow: auto;"
      @after-leave="resetAccountModalContext"
    >
      <template #header>
        <div class="panel-modal-header">
          <span class="panel-modal-icon"><UserPlusGlyph /></span>
          <span class="panel-modal-titles">
            <strong>{{ accountModalTitle }}</strong>
            <small>{{ isAnyRouterAccount ? 'Any Router · 签到与账号设置' : '维护公益站、GLaDOS 与 dian115 账号' }}</small>
          </span>
        </div>
      </template>

      <div class="account-kind-switch">
        <div>
          <strong>账号类型</strong>
          <span>{{ accountKindSwitchDescription }}</span>
        </div>
        <n-select
          v-model:value="accountKind"
          class="account-kind-select"
          :options="accountKindOptions"
          :disabled="accountKindLocked"
        />
      </div>

      <n-form v-if="accountKind === 'public'" label-placement="top" class="account-form designed-form" :class="{ 'any-account-form': isAnyRouterAccount }" autocomplete="off">
        <div class="form-autofill-guard" aria-hidden="true">
          <input type="text" tabindex="-1" autocomplete="username" name="public-checkin-autofill-username" />
          <input type="password" tabindex="-1" autocomplete="new-password" name="public-checkin-autofill-password" />
        </div>

        <section class="form-section">
          <h3 class="form-section-title"><LinkGlyph />站点信息</h3>
          <div class="form-grid">
            <n-form-item label="站点名称">
              <n-input
                v-model:value="accountForm.siteName"
                placeholder="例如：公益站 A"
                :input-props="accountSiteNameInputProps"
              />
            </n-form-item>
            <n-form-item label="站点 URL">
              <n-input
                v-model:value="accountForm.siteUrl"
                placeholder="https://new-api.example.com"
                :input-props="accountSiteUrlInputProps"
              />
            </n-form-item>
          </div>
        </section>

        <section v-if="isAnyRouterAccount" class="form-section any-checkin-panel">
          <div class="any-section-heading"><h3 class="form-section-title"><ClockGlyph />签到方式</h3><span class="any-service-label">Any Router</span></div>
          <div class="any-mode-options" role="radiogroup" aria-label="Any Router 签到方式">
            <label class="any-mode-option" :class="{ 'is-selected': accountForm.anyRouterMode === 'checkin' }">
              <input type="radio" name="any-router-mode" value="checkin" :checked="accountForm.anyRouterMode === 'checkin'" @change="setAnyRouterMode('checkin')" />
              <span><strong>新版签到 <small>推荐</small></strong><span>使用访问令牌，每日领取签到奖励</span></span>
            </label>
            <label class="any-mode-option" :class="{ 'is-selected': accountForm.anyRouterMode === 'visit' }">
              <input type="radio" name="any-router-mode" value="visit" :checked="accountForm.anyRouterMode === 'visit'" @change="setAnyRouterMode('visit')" />
              <span><strong>旧版登录访问</strong><span>使用浏览器会话，奖励以站点发放为准</span></span>
            </label>
          </div>
        </section>

        <section class="form-section">
          <h3 class="form-section-title"><KeyGlyph />{{ anyNewCheckin ? '访问授权' : '登录凭据' }}</h3>
          <n-form-item :label="anyNewCheckin ? '访问令牌' : editingAccount ? 'Key（留空则不修改）' : 'Key'">
            <n-input v-if="anyNewCheckin" v-model:value="accountForm.key" type="password" show-password-on="click" :input-props="accountKeyInputProps" placeholder="粘贴以 nap_ 开头的访问令牌" />
            <n-input
              v-else
              v-model:value="accountForm.key"
              type="textarea"
              :autosize="{ minRows: 4, maxRows: 8 }"
              :input-props="accountKeyInputProps"
              placeholder='Cookie: session=...; acw_tc=...
或 access_token
或 {"username":"username","password":"password"}'
            />
            <template #feedback>
              <template v-if="anyNewCheckin">在 Any Router「安全与访问」创建令牌，开启钱包读取与编辑权限。令牌加密保存，留空可保留当前授权。</template>
              <template v-else-if="isAnyRouterAccount">粘贴包含 new_api_refresh 的浏览器 Cookie，登录会话会自动续期并加密保存。</template>
              <template v-else>会自动识别 Cookie、Authorization、访问令牌和用户名/密码，服务端加密保存。</template>
            </template>
          </n-form-item>

          <n-form-item :label="anyNewCheckin ? '用户 ID' : editingAccount ? 'User ID / New-Api-User（修改 Key 时填写）' : 'User ID / New-Api-User'">
            <n-input v-if="anyNewCheckin" v-model:value="accountForm.platformUserId" placeholder="个人资料页显示的用户 ID" :input-props="accountPlatformUserIdInputProps" />
            <SecretInput
              v-else
              v-model:value="accountForm.platformUserId"
              placeholder="可从浏览器 Network 请求头 New-Api-User 中复制"
              :input-props="accountPlatformUserIdInputProps"
            />
          </n-form-item>
        </section>

        <section class="form-section">
          <h3 class="form-section-title"><GearGlyph />{{ isAnyRouterAccount ? '自动执行' : '账号选项' }}</h3>
          <div v-if="isAnyRouterAccount" class="any-automation">
            <div class="any-toggle-row"><div><strong id="any-auto-label">每天自动签到</strong><p>{{ anyScheduleDescription }}</p></div><n-switch v-model:value="accountForm.checkinEnabled" aria-labelledby="any-auto-label" /></div>
            <div class="any-toggle-row"><div><strong id="any-proxy-label">通过本地代理连接</strong><p>直连可用时保持关闭</p></div><n-switch v-model:value="accountForm.useProxy" aria-labelledby="any-proxy-label" /></div>
          </div>
          <div v-else class="switch-row">
            <n-checkbox v-model:checked="accountForm.checkinEnabled">启用自动签到</n-checkbox>
            <n-checkbox v-model:checked="accountForm.useProxy">启用本地代理</n-checkbox>
          </div>
        </section>
        <div v-if="anyCheckinFeedback" class="any-checkin-feedback" :class="{ 'is-error': !anyCheckinFeedback.success }" role="status" aria-live="polite">
          <span class="any-feedback-icon"><InfoGlyph /></span><div><strong>{{ anyCheckinFeedback.title }}</strong><p>{{ anyCheckinFeedback.detail }}</p></div>
        </div>
      </n-form>

      <n-form v-else-if="accountKind === 'glados'" label-placement="top" class="account-form designed-form glados-form" autocomplete="off">
        <div class="form-autofill-guard" aria-hidden="true">
          <input type="text" tabindex="-1" autocomplete="username" name="glados-autofill-username" />
          <input type="password" tabindex="-1" autocomplete="new-password" name="glados-autofill-password" />
        </div>

        <section class="form-section">
          <h3 class="form-section-title"><UserPlusGlyph />账号信息</h3>
          <n-form-item label="账号名称">
            <n-input v-model:value="gladosForm.label" placeholder="例如：GLaDOS A" />
          </n-form-item>

          <n-form-item :label="editingGladosAccount ? 'Cookie（留空则不修改）' : 'Cookie'">
            <SecretInput
              v-model:value="gladosForm.cookie"
              placeholder="koa:sess=eyJ...; koa:sess.sig=..."
              :input-props="accountGladosCookieInputProps"
            />
            <template #feedback>
              从浏览器 GLaDOS 控制台「Network → 请求头 → Cookie」复制，服务端加密保存。
            </template>
          </n-form-item>
        </section>

        <section class="form-section">
          <h3 class="form-section-title"><GearGlyph />签到与兑换</h3>
          <div class="switch-row">
            <n-checkbox v-model:checked="gladosForm.checkinEnabled">启用自动签到</n-checkbox>
            <n-checkbox v-model:checked="gladosForm.exchangeEnabled">启用积分兑换</n-checkbox>
            <n-checkbox v-model:checked="gladosForm.useProxy">使用系统代理</n-checkbox>
          </div>
          <div class="glados-proxy-hint">
            默认直连 glados.cloud。仅当服务器无法直连时才勾选；若系统代理的规则未覆盖该域名，走代理反而会连接失败。
          </div>

          <n-form-item v-if="gladosForm.exchangeEnabled" label="积分兑换计划">
            <n-select v-model:value="gladosForm.exchangePlan" :options="gladosExchangePlanOptions" />
            <template #feedback>签到后总积分达到所选门槛才会触发兑换成 GLaDOS 天数。</template>
          </n-form-item>
        </section>
      </n-form>

      <n-form v-else-if="accountKind === 'dian115'" label-placement="top" class="account-form designed-form dian115-form" autocomplete="off">
        <section class="form-section">
          <h3 class="form-section-title"><UserPlusGlyph />MADREEL · Telegram 签到</h3>
          <n-form-item label="账号名称"><n-input v-model:value="dian115Form.label" placeholder="例如：dian115 主号" /></n-form-item>
          <div class="form-grid">
            <n-form-item label="Telegram api_id"><n-input v-model:value="dian115Form.apiId" placeholder="从 my.telegram.org 获取" :input-props="{ inputmode: 'numeric', autocomplete: 'off' }" /></n-form-item>
            <n-form-item label="Telegram api_hash">
              <n-input v-model:value="dian115Form.apiHash" placeholder="32 位 api_hash" :input-props="{ autocomplete: 'off', spellcheck: false }" />
            </n-form-item>
          </div>
          <p class="form-help">在 <a href="https://my.telegram.org" target="_blank" rel="noopener noreferrer">my.telegram.org</a> 的 API development tools 创建应用。保存配置后连接个人 Telegram 账号。</p>
          <n-form-item label="签到模式"><n-radio-group v-model:value="dian115Form.checkinMode"><n-radio value="normal">普通签到 /qd</n-radio><n-radio value="lucky">运气签到 /lqd</n-radio></n-radio-group></n-form-item>
        </section>
        <Dian115TelegramConnection v-model:phone="dian115Form.phone" :account-id="editingDian115Account?.id" :connected="editingDian115Account?.telegramConnected" @changed="refreshDian115Connection" />
        <section class="form-section">
          <h3 class="form-section-title"><GearGlyph />账号选项</h3>
          <div class="switch-row">
            <n-checkbox v-model:checked="dian115Form.checkinEnabled" :disabled="!editingDian115Account?.telegramConnected">启用自动签到</n-checkbox>
            <n-checkbox v-model:checked="dian115Form.wheelEnabled" :disabled="!editingDian115Account?.telegramConnected">签到后转盘 20</n-checkbox>
            <n-checkbox v-model:checked="dian115Form.useProxy">使用系统代理</n-checkbox>
          </div>
          <p class="form-help">签到确认后每天最多执行一次 /zp 20。会扣除转盘积分；已手动完成则跳过，结果未确认时不自动重发。</p>
        </section>
      </n-form>

      <PokemonRenewalView
        v-else
        embedded
        @accounts-changed="handlePokemonAccountsChanged"
      />

      <!--
        必须保持为单个静态具名插槽：具名插槽上直接写 v-if/v-else-if 会生成 DYNAMIC_SLOTS，
        经 naive-ui 的 NModal -> BodyWrapper -> NCard 逐层转发后不会随 accountKind 更新，
        footer 会被冻结在弹框首次渲染时的那一份。条件必须放在插槽内部。
      -->
      <template #footer>
        <div v-if="accountKind !== 'pokemon'" class="modal-footer">
          <n-button
            :loading="connectionTesting"
            :disabled="accountKind === 'dian115' && dian115Saving"
            @click="accountKind === 'glados' ? testGladosConnection() : accountKind === 'dian115' ? testDian115Connection() : testFormConnection()"
          >
            {{ anyNewCheckin ? '检测新版签到' : '检测连接' }}
          </n-button>
          <div class="modal-footer-actions">
            <n-button :disabled="accountKind === 'dian115' && dian115Saving" @click="accountModalVisible = false">{{ accountKind === 'dian115' ? '关闭' : '取消' }}</n-button>
            <n-button
              type="primary"
              :loading="accountKind === 'dian115' ? dian115Saving : accountSaving"
              @click="accountKind === 'glados' ? submitGladosAccount() : accountKind === 'dian115' ? submitDian115Account() : submitAccount()"
            >
              {{ anyNewCheckin && accountForm.checkinEnabled ? '保存并启用' : '保存' }}
            </n-button>
          </div>
        </div>
      </template>
    </n-modal>

    <n-modal v-model:show="logModalVisible" preset="card" class="public-checkin-modal log-modal" style="width: min(920px, 94vw); border-radius: 12px;">
      <template #header>
        <div class="panel-modal-header">
          <span class="panel-modal-icon"><ListGlyph /></span>
          <span class="panel-modal-titles">
            <strong>签到日志</strong>
            <small>按来源查看签到、重试与失败记录</small>
          </span>
        </div>
      </template>

      <div class="log-panel">
        <div class="log-filters">
          <n-select v-model:value="logSource" :options="logSourceOptions" />
          <n-select v-model:value="logFilters.accountId" clearable placeholder="全部账号" :options="accountOptions" />
          <n-select v-model:value="logFilters.status" clearable placeholder="全部状态" :options="statusOptions" />
          <n-date-picker v-model:value="logFilters.startDate" type="date" clearable placeholder="开始日期" />
          <n-date-picker v-model:value="logFilters.endDate" type="date" clearable placeholder="结束日期" />
          <n-button @click="resetLogFilters">重置</n-button>
        </div>
        <n-data-table
          :columns="logColumns"
          :data="activeLogs.items"
          :bordered="false"
          :single-line="true"
          :pagination="false"
          size="small"
          class="log-table"
        />
        <div class="log-pagination">
          <span>共 {{ activeLogs.total }} 条</span>
          <n-pagination :page="logPage" :page-count="logPageCount" @update:page="setLogPage" />
        </div>
      </div>
    </n-modal>

    <n-modal
      v-model:show="announcementsModalVisible"
      preset="card"
      class="public-checkin-modal announcements-modal"
      :title="announcementsModalTitle"
      style="width: min(860px, 96vw); border-radius: 16px;"
    >
      <div class="announcements-panel">
        <div class="announcements-toolbar">
          <div class="announcements-toolbar-copy">
            <span class="announcements-site">{{ announcementModalAccount?.site.name || '公益站公告' }}</span>
            <span class="announcements-meta">{{ announcementsMetaText }}</span>
          </div>
          <n-button
            class="announcement-sync-btn"
            :loading="announcementsSyncing"
            :disabled="!announcementModalAccount"
            @click="syncAnnouncementsManually"
          >
            同步公告
          </n-button>
        </div>

        <div v-if="announcementsLoading && !announcements.length" class="announcements-skeleton-list" aria-live="polite">
          <div v-for="index in 3" :key="index" class="announcement-skeleton-card"></div>
        </div>

        <div v-else-if="announcementError && !announcements.length" class="announcement-state announcement-state-error" role="alert">
          <div class="announcement-state__title">这次没有拿到公告</div>
          <div class="announcement-state__text">{{ announcementError }}</div>
          <n-button class="announcement-sync-btn" :loading="announcementsSyncing" @click="syncAnnouncementsManually">
            重新同步
          </n-button>
        </div>

        <div v-else-if="!announcements.length" class="announcement-state">
          <div class="announcement-state__title">还没有发现公告</div>
          <div class="announcement-state__text">
            通知和系统公告会统一归并在这里。打开弹框后会先读本地记录，再自动同步一次站点公告。
          </div>
        </div>

        <template v-else>
          <div v-if="announcementError" class="announcement-inline-error" role="alert">
            {{ announcementError }}
          </div>

          <div class="announcements-list">
            <article
              v-for="item in announcements"
              :key="item.id"
              class="announcement-card"
              :class="[`is-${item.level}`, { 'is-collapsed': !isAnnouncementExpanded(item.id) }]"
            >
              <div class="announcement-card__header">
                <div class="announcement-card__title-wrap">
                  <h3 class="announcement-card__title">{{ item.title || '站点公告' }}</h3>
                  <n-tag :type="announcementLevelTagType(item.level)" size="small" :bordered="false">
                    {{ announcementLevelLabel(item.level) }}
                  </n-tag>
                </div>
                <div class="announcement-card__meta">
                  <span>首次发现 {{ formatAnnouncementTime(item.firstSeenAt || item.lastSeenAt) }}</span>
                  <span class="announcement-read-state" :class="{ 'is-unread': !item.readAt }">
                    {{ item.readAt ? '已读' : '未读' }}
                  </span>
                  <button
                    class="announcement-card__toggle"
                    type="button"
                    :aria-expanded="isAnnouncementExpanded(item.id)"
                    @click="toggleAnnouncementExpanded(item.id)"
                  >
                    {{ isAnnouncementExpanded(item.id) ? '收起' : '展开' }}
                  </button>
                </div>
              </div>

              <div
                v-if="isAnnouncementExpanded(item.id)"
                class="announcement-card__content"
                v-html="renderAnnouncementHtml(item.content)"
              ></div>

              <div class="announcement-card__footer">
                <span class="announcement-card__seen">最近同步 {{ formatAnnouncementTime(item.lastSeenAt || item.firstSeenAt) }}</span>
                <a
                  v-if="item.sourceUrl"
                  class="announcement-card__source"
                  :href="item.sourceUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  查看来源
                </a>
                <span v-else class="announcement-card__source is-muted">无来源链接</span>
              </div>
            </article>
          </div>
        </template>
      </div>

      <template #footer>
        <div class="modal-footer">
          <div class="announcements-footer-note">
            {{ announcementsSyncing ? '正在抓取站点公告，完成后会自动清掉未读数。' : '公告只在首次发现时推送 Telegram；后续刷新只更新本地记录。' }}
          </div>
          <div class="modal-footer-actions">
            <n-button @click="announcementsModalVisible = false">关闭</n-button>
          </div>
        </div>
      </template>
    </n-modal>

    <n-modal
      v-model:show="settingsModalVisible"
      preset="card"
      class="public-checkin-modal settings-modal"
      :bordered="false"
      style="width: min(880px, 94vw); max-height: calc(100dvh - 32px); margin: 16px auto; border-radius: 16px;"
    >
      <template #header>
        <div class="panel-modal-header">
          <span class="panel-modal-icon"><SlidersGlyph /></span>
          <span class="panel-modal-titles">
            <strong>调度设置</strong>
            <small>签到计划、失败重试与检测频率</small>
          </span>
        </div>
      </template>

      <div class="settings-banner">
        <InfoGlyph />
        <span>签到设置从<b>次日生效</b>，当天沿用已生成的计划；首次启用也从次日开始。</span>
      </div>

      <n-form label-placement="top" class="settings-form">
        <section class="form-section">
          <h3 class="form-section-title"><ClockGlyph />执行计划与时间段</h3>
          <n-form-item label="执行方式">
            <n-select v-model:value="settingsForm.scheduleMode" :options="[{ label: '每天随机时间（推荐）', value: 'random' }, { label: '每天固定时间', value: 'fixed' }]" />
          </n-form-item>
          <div v-if="settingsForm.scheduleMode === 'random'" class="schedule-fields">
            <n-form-item label="随机开始时间" :validation-status="settingsErrors.randomStartTime ? 'error' : undefined" :feedback="settingsErrors.randomStartTime">
              <n-time-picker v-model:formatted-value="settingsForm.randomStartTime" placeholder="随机开始时间" format="HH:mm" value-format="HH:mm" :clearable="false" style="width: 100%;" />
            </n-form-item>
            <n-form-item label="随机结束时间" :validation-status="settingsErrors.randomEndTime ? 'error' : undefined" :feedback="settingsErrors.randomEndTime">
              <n-time-picker v-model:formatted-value="settingsForm.randomEndTime" placeholder="随机结束时间" format="HH:mm" value-format="HH:mm" :clearable="false" style="width: 100%;" />
            </n-form-item>
          </div>
          <n-form-item v-else label="每日签到时间" :validation-status="settingsErrors.checkinTime ? 'error' : undefined" :feedback="settingsErrors.checkinTime">
            <n-time-picker
              v-model:formatted-value="settingsForm.checkinTime"
              format="HH:mm"
              value-format="HH:mm"
              clearable
              placeholder="请选择签到时间"
              style="width: 100%;"
            />
          </n-form-item>
          <p class="form-hint">随机模式下每天在所选时间窗内生成一次开始时间，避免整点集中请求。</p>
        </section>

        <section class="form-section">
          <h3 class="form-section-title"><RetryGlyph />失败重试策略</h3>
          <n-form-item label="失败后额外重试次数" :validation-status="settingsErrors.maxRetries ? 'error' : undefined" :feedback="settingsErrors.maxRetries">
            <n-input-number v-model:value="settingsForm.maxRetries" :input-props="{ 'aria-label': '失败后额外重试次数' }" :min="0" :max="3" :precision="0" button-placement="both" style="width: 100%;">
              <template #suffix>次</template>
            </n-input-number>
          </n-form-item>
          <div class="schedule-fields">
            <n-form-item label="最短重试间隔（分钟）" :validation-status="settingsErrors.retryMinMinutes ? 'error' : undefined" :feedback="settingsErrors.retryMinMinutes">
              <n-input-number v-model:value="settingsForm.retryMinMinutes" :input-props="{ 'aria-label': '最短重试间隔（分钟）' }" :min="1" :max="1440" :precision="0" button-placement="both" style="width: 100%;">
                <template #suffix>分钟</template>
              </n-input-number>
            </n-form-item>
            <n-form-item label="最长重试间隔（分钟）" :validation-status="settingsErrors.retryMaxMinutes ? 'error' : undefined" :feedback="settingsErrors.retryMaxMinutes">
              <n-input-number v-model:value="settingsForm.retryMaxMinutes" :input-props="{ 'aria-label': '最长重试间隔（分钟）' }" :min="1" :max="1440" :precision="0" button-placement="both" style="width: 100%;">
                <template #suffix>分钟</template>
              </n-input-number>
            </n-form-item>
          </div>
          <p class="form-hint">整批账号每天随机开始一次；仅失败账号按随机间隔重试，成功即停止，重试不跨天。</p>
        </section>

        <section class="form-section">
          <h3 class="form-section-title"><GearGlyph />系统与检测频率</h3>
          <div class="schedule-fields">
            <n-form-item label="公告自动检测">
              <n-select v-model:value="settingsForm.announcementPollingIntervalMinutes" :options="announcementPollingOptions" />
            </n-form-item>
            <n-form-item label="时区">
              <n-select v-model:value="settingsForm.timezone" :options="timezoneOptions" />
            </n-form-item>
          </div>
          <p class="form-hint">公告检测任务串行执行且不可重叠，避免给公益站造成明显压力。</p>
        </section>

        <div class="schedule-status" role="status" aria-live="polite">
          <div class="schedule-status-header">
            <strong>今日计划状态</strong>
            <span v-if="schedulerStatus" class="status-tag">{{ scheduleStateLabels[schedulerStatus.state] }}</span>
          </div>
          <div v-if="schedulerStatus" class="schedule-status-body">
            <span>当前计划时区：{{ schedulerStatus.timezone }}</span>
            <span>今日计划时间：{{ formatScheduleTime(schedulerStatus.plannedAt) }}</span>
            <span>待重试账号：{{ schedulerStatus.pendingRetries }}</span>
            <span>下次执行时间：{{ formatScheduleTime(schedulerStatus.nextRunAt) }}</span>
            <span v-if="schedulerStatus.activationDate && schedulerStatus.localDate < schedulerStatus.activationDate">首次启用日期：{{ schedulerStatus.activationDate }}</span>
          </div>
          <span v-else class="schedule-status-empty">{{ schedulerStatusError || '正在读取今日计划…' }}</span>
        </div>
      </n-form>

      <template #footer>
        <div class="modal-footer">
          <n-button type="error" ghost @click="cleanupLogs">清理 30 天前日志</n-button>
          <div class="modal-footer-actions">
            <n-button @click="settingsModalVisible = false">取消</n-button>
            <n-button type="primary" :loading="settingsSaving" @click="submitSettings">保存设置</n-button>
          </div>
        </div>
      </template>
    </n-modal>

  </div>
</template>

<script setup lang="ts">
import { DEFAULT_CHECKIN_POLICY, validateCheckinPolicy, type CheckinSchedulerStatus } from '../../shared/checkin-schedule';
import { computed, h, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import {
  NButton,
  NCheckbox,
  NDataTable,
  NDatePicker,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NModal,
  NPagination,
  NRadio,
  NRadioGroup,
  NSelect,
  NSwitch,
  NTag,
  NTimePicker,
  createDiscreteApi,
  type DataTableColumns
} from 'naive-ui';
import SecretInput from '../components/SecretInput.vue';
import { ClockGlyph, GearGlyph, InfoGlyph, KeyGlyph, LinkGlyph, ListGlyph, MegaphoneGlyph, RetryGlyph, SlidersGlyph, UserPlusGlyph } from '../components/icons';
import PokemonRenewalView from './PokemonRenewalView.vue';
import Dian115TelegramConnection from '../components/Dian115TelegramConnection.vue';
import { api } from '../api';
import { usePublicCheckinConsole } from '../state/public-checkin-console';
import { renderPublicCheckinAnnouncementContent } from '../utils/public-checkin-announcements';
import { copyToClipboard } from '../utils/clipboard';
import type {
  PublicCheckinAccount,
  AnyRouterCheckinMode,
  PublicCheckinAnnouncement,
  PublicCheckinLog,
  PublicCheckinStatus,
  PublicCheckinSettings,
  PokemonRenewalAccount,
  GladosCheckinAccount,
  GladosCheckinLogResponse,
  GladosExchangePlan,
  Dian115CheckinAccount,
  Dian115CheckinLogResponse,
  Dian115CheckinMode
} from '../types';

const { dialog, message } = createDiscreteApi(['dialog', 'message']);
const publicCheckin = usePublicCheckinConsole();
const {
  accounts,
  settings,
  logs,
  loading,
  accountSaving,
  settingsSaving,
  busyAccountId,
  busyAccountAction,
  globalBusy,
  hasAccounts,
  formatMoney,
  formatCompactMoney,
  formatTime,
  buildPayload,
  loadInitialData,
  reloadSummary,
  loadLogs,
  saveAccount,
  deleteAccount,
  testAccount,
  runAccountCheckin,
  refreshAccountBalance,
  runAllCheckin,
  refreshAllBalances,
  saveSettings,
  cleanupLogs,
  handleApiError
} = publicCheckin;

const accountModalVisible = ref(false);
const accountKind = ref<'public' | 'pokemon' | 'glados' | 'dian115'>('public');
const accountKindLocked = ref(false);
const pokemonAccounts = ref<PokemonRenewalAccount[]>([]);
const pokemonLoading = ref(true);
const gladosAccounts = ref<GladosCheckinAccount[]>([]);
const gladosLoading = ref(true);
const dian115Accounts = ref<Dian115CheckinAccount[]>([]);
const dian115Loading = ref(true);
const logModalVisible = ref(false);
const announcementsModalVisible = ref(false);
const settingsModalVisible = ref(false);
const connectionTesting = ref(false);
const editingAccount = ref<PublicCheckinAccount | null>(null);
const editingGladosAccount = ref<GladosCheckinAccount | null>(null);
const editingDian115Account = ref<Dian115CheckinAccount | null>(null);
const announcementModalAccount = ref<PublicCheckinAccount | null>(null);
const announcements = ref<PublicCheckinAnnouncement[]>([]);
const announcementsLoading = ref(false);
const announcementsSyncing = ref(false);
const announcementError = ref('');
const expandedAnnouncementIds = ref<Set<number>>(new Set());
const accountPage = ref(1);
const accountPageSize = 12;
const logPage = ref(1);
const logPageSize = 10;
const announcementCache = new Map<number, PublicCheckinAnnouncement[]>();
let announcementSessionId = 0;
let announcementSyncedSessionId: number | null = null;


type AccountListRow =
  | { key: string; kind: 'public'; account: PublicCheckinAccount }
  | { key: string; kind: 'glados'; account: GladosCheckinAccount }
  | { key: string; kind: 'dian115'; account: Dian115CheckinAccount }
  | { key: 'pokemon'; kind: 'pokemon' };

const accountKindOptions = [
  { label: '公益站', value: 'public' },
  { label: '宝可梦', value: 'pokemon' },
  { label: 'GLaDOS', value: 'glados' },
  { label: 'dian115', value: 'dian115' }
];

const gladosExchangePlanOptions: Array<{ label: string; value: GladosExchangePlan }> = [
  { label: 'plan100 · 100积分兑10天', value: 'plan100' },
  { label: 'plan200 · 200积分兑30天', value: 'plan200' },
  { label: 'plan500 · 500积分兑100天', value: 'plan500' }
];

const accountSiteNameInputProps = {
  autocomplete: 'off',
  name: 'public-checkin-site-name',
  spellcheck: false
};

const accountSiteUrlInputProps = {
  autocomplete: 'off',
  name: 'public-checkin-site-url',
  spellcheck: false
};

const accountKeyInputProps = {
  autocomplete: 'new-password',
  name: 'public-checkin-credential-key',
  spellcheck: false
};

const accountPlatformUserIdInputProps = {
  autocomplete: 'off',
  inputmode: 'numeric',
  name: 'public-checkin-platform-user-id',
  spellcheck: false
} as const;

const accountForm = reactive({
  siteName: '',
  siteUrl: '',
  key: '',
  platformUserId: '',
  checkinEnabled: true,
  useProxy: true,
  anyRouterMode: 'checkin' as AnyRouterCheckinMode
});

const isAnyRouterAccount = computed(() => accountKind.value === 'public' && /\bany\s*router\b/i.test(`${accountForm.siteName} ${accountForm.siteUrl}`));
const anyNewCheckin = computed(() => isAnyRouterAccount.value && accountForm.anyRouterMode === 'checkin');
const anyCheckinFeedback = ref<{ success: boolean; title: string; detail: string } | null>(null);
const anyScheduleDescription = computed(() => settings.scheduleMode === 'random'
  ? `每天 ${settings.randomStartTime}–${settings.randomEndTime} 随机执行，已签到时自动跳过领取`
  : `每天 ${settings.checkinTime} 执行，已签到时自动跳过领取`);
watch(() => [accountForm.key, accountForm.siteUrl, accountForm.platformUserId, accountForm.useProxy, accountForm.anyRouterMode], () => { anyCheckinFeedback.value = null; });
function setAnyRouterMode(mode: AnyRouterCheckinMode): void {
  if (accountForm.anyRouterMode === mode) return;
  accountForm.anyRouterMode = mode;
  accountForm.key = '';
}

const accountGladosCookieInputProps = {
  autocomplete: 'new-password',
  name: 'glados-checkin-cookie',
  spellcheck: false
};

const gladosForm = reactive({
  label: '',
  cookie: '',
  checkinEnabled: true,
  exchangeEnabled: false,
  useProxy: false,
  exchangePlan: 'plan500' as GladosExchangePlan
});

const dian115Form = reactive({
  label: '', apiId: '', apiHash: '', phone: '', checkinMode: 'lucky' as Dian115CheckinMode,
  checkinEnabled: false, wheelEnabled: false, useProxy: false
});
const dian115Saving = ref(false);

const dian115CheckinModeOptions: Array<{ label: string; value: Dian115CheckinMode }> = [
  { label: '普通签到', value: 'normal' },
  { label: '运气签到', value: 'lucky' }
];

const settingsForm = reactive<PublicCheckinSettings>({
  ...DEFAULT_CHECKIN_POLICY,
  checkinCron: '0 8 * * *',
  checkinTime: '08:00',
  timezone: 'Asia/Shanghai',
  announcementPollingIntervalMinutes: 30
});

const settingsSubmitted = ref(false);
const settingsErrors = computed<Partial<Record<keyof PublicCheckinSettings, string>>>(() => settingsSubmitted.value ? {
  ...validateCheckinPolicy(settingsForm),
  checkinTime: settingsForm.scheduleMode === 'fixed' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(settingsForm.checkinTime || '') ? '请选择有效的签到时间' : undefined
} : {});
const schedulerStatus = ref<CheckinSchedulerStatus | null>(null);
const schedulerStatusError = ref('');
const scheduleStateLabels = { pending: '等待执行', running: '执行中／等待重试', completed: '已结束', skipped: '今日跳过', inactive: '尚未生成' };
let scheduleStatusTimer: ReturnType<typeof setInterval> | null = null;
let scheduleStatusLoading = false;

function formatScheduleTime(timestamp: number | null): string {
  return timestamp == null ? '暂无安排' : new Intl.DateTimeFormat('zh-CN', {
    timeZone: schedulerStatus.value?.timezone || settingsForm.timezone,
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).format(new Date(timestamp * 1000));
}

async function refreshScheduleStatus(): Promise<void> {
  if (scheduleStatusLoading) return;
  scheduleStatusLoading = true;
  try {
    schedulerStatus.value = await api.getPublicCheckinSchedulerStatus();
    schedulerStatusError.value = '';
  } catch (error) {
    schedulerStatus.value = null;
    schedulerStatusError.value = error instanceof Error ? error.message : '读取今日计划失败';
  } finally {
    scheduleStatusLoading = false;
  }
}

watch(settingsModalVisible, (visible) => {
  if (scheduleStatusTimer) clearInterval(scheduleStatusTimer);
  scheduleStatusTimer = null;
  if (visible) {
    void refreshScheduleStatus();
    scheduleStatusTimer = setInterval(() => { void refreshScheduleStatus(); }, 30_000);
  }
});

const logFilters = reactive<{
  accountId: number | null;
  status: PublicCheckinStatus | null;
  startDate: number | null;
  endDate: number | null;
}>({
  accountId: null,
  status: null,
  startDate: null,
  endDate: null
});

// 公益站、GLaDOS 与 dian115 各自走自己的服务端分页，所以日志按来源三选一展示，分页与总数语义才不会串。
type LogSource = 'public' | 'glados' | 'dian115';
const logSource = ref<LogSource>('public');
const logSourceOptions: Array<{ label: string; value: LogSource }> = [
  { label: '来源：公益站', value: 'public' },
  { label: '来源：GLaDOS', value: 'glados' },
  { label: '来源：dian115', value: 'dian115' }
];
const gladosLogs = reactive<GladosCheckinLogResponse>({ items: [], total: 0, limit: 0, offset: 0 });
const dian115Logs = reactive<Dian115CheckinLogResponse>({ items: [], total: 0, limit: 0, offset: 0 });
const activeLogs = computed(() => (logSource.value === 'glados' ? gladosLogs : logSource.value === 'dian115' ? dian115Logs : logs));

const accountOptions = computed(() => (
  logSource.value === 'glados'
    ? gladosAccounts.value.map((account) => ({ label: account.label, value: account.id }))
    : logSource.value === 'dian115'
      ? dian115Accounts.value.map((account) => ({ label: account.label, value: account.id }))
      : accounts.value.map((account) => ({ label: account.site.name, value: account.id }))
));

const statusOptions = [
  { label: '成功', value: 'success' },
  { label: '失败', value: 'failed' },
  { label: '跳过', value: 'skipped' }
];

const timezoneOptions = ['Asia/Shanghai', 'UTC', 'Asia/Tokyo', 'America/Los_Angeles', 'America/New_York', 'Europe/London']
  .map((value) => ({ label: value, value }));
const announcementPollingOptions: Array<{ label: string; value: 15 | 30 | 60 }> = [
  { label: '15 分钟一次', value: 15 },
  { label: '30 分钟一次', value: 30 },
  { label: '60 分钟一次', value: 60 }
];

const accountRows = computed<AccountListRow[]>(() => [
  ...accounts.value.map((account) => ({ key: `public:${account.id}`, kind: 'public' as const, account })),
  ...gladosAccounts.value.map((account) => ({ key: `glados:${account.id}`, kind: 'glados' as const, account })),
  ...dian115Accounts.value.map((account) => ({ key: `dian115:${account.id}`, kind: 'dian115' as const, account })),
  ...(pokemonAccounts.value.length ? [{ key: 'pokemon' as const, kind: 'pokemon' as const }] : [])
]);
// 整表加载态只在表格还没有任何行时展示；有数据后的刷新一律静默更新，避免整页闪烁
const initialTableLoading = computed(() => (
  !accountRows.value.length
  && Boolean(loading.value || pokemonLoading.value || gladosLoading.value || dian115Loading.value)
));

const accountPageCount = computed(() => Math.max(1, Math.ceil(accountRows.value.length / accountPageSize)));
const pagedAccountRows = computed(() => {
  if (accountPage.value > accountPageCount.value) accountPage.value = accountPageCount.value;
  const start = (accountPage.value - 1) * accountPageSize;
  return accountRows.value.slice(start, start + accountPageSize);
});
const accountModalTitle = computed(() => {
  if (accountKind.value === 'pokemon') return '宝可梦套餐续费';
  if (accountKind.value === 'glados') return editingGladosAccount.value ? '编辑 GLaDOS 账号' : '添加 GLaDOS 账号';
  if (accountKind.value === 'dian115') return editingDian115Account.value ? '编辑 dian115 账号' : '添加 dian115 账号';
  return editingAccount.value ? '编辑账号' : '添加账号';
});
const accountKindSwitchDescription = computed(() => {
  if (accountKind.value === 'pokemon') return '一个入口维护全部宝可梦账号';
  if (accountKind.value === 'glados') return 'GLaDOS 节点签到与积分兑换';
  if (accountKind.value === 'dian115') return 'dian115 影音站签到与积分';
  return '公益站签到与余额账号';
});
const logPageCount = computed(() => Math.max(1, Math.ceil(activeLogs.value.total / logPageSize)));
type PublicCheckinBusyAction = NonNullable<typeof busyAccountAction.value>;
const announcementsModalTitle = computed(() => {
  const siteName = announcementModalAccount.value?.site.name;
  return siteName ? `公益站公告 · ${siteName}` : '公益站公告';
});
const announcementsMetaText = computed(() => {
  const account = announcementModalAccount.value;
  if (!account) return '通知和系统公告会统一归并在一个公告流里。';
  if (announcementsSyncing.value) return '正在同步站点公告...';
  if (announcements.value.length === 0) return '暂时还没有抓到通知或系统公告。';
  const unreadCount = announcements.value.filter((item) => !item.readAt).length;
  return `共 ${announcements.value.length} 条，${unreadCount > 0 ? `${unreadCount} 条未读` : '已全部读完'}`;
});

const logColumns: DataTableColumns<PublicCheckinLog> = [
  {
    title: '账号',
    key: 'account',
    minWidth: 150,
    render(row) {
      const label = row.accountLabel || row.siteName || '-';
      const siteName = row.siteName || '';
      const text = siteName && siteName !== label ? `${label} · ${siteName}` : label;
      return h('span', { class: 'log-account-name', title: text }, text);
    }
  },
  {
    title: '触发',
    key: 'triggeredBy',
    width: 76,
    render(row) {
      return row.triggeredBy === 'manual' ? '手动' : '定时';
    }
  },
  {
    title: '状态',
    key: 'status',
    width: 76,
    render(row) {
      return h(NTag, { type: statusTagType(row.status), size: 'small', bordered: false }, { default: () => statusLabel(row.status) });
    }
  },
  {
    title: '奖励',
    key: 'reward',
    width: 86,
    render(row) {
      // GLaDOS 与 dian115 的奖励是整数积分，公益站是额度金额，共用这张表但格式不同。
      if (logSource.value === 'glados' || logSource.value === 'dian115') {
        return row.reward == null ? '-' : `+${row.reward}`;
      }
      return formatMoney(row.reward);
    }
  },
  {
    title: '说明',
    key: 'message',
    minWidth: 220,
    render(row) {
      return row.rewardNote || row.errorMessage || '-';
    }
  },
  {
    title: '执行时间',
    key: 'executedAt',
    width: 160,
    render(row) {
      return formatTime(row.executedAt);
    }
  }
];

function healthLabel(value: string): string {
  if (value === 'normal') return '正常';
  if (value === 'abnormal') return '异常';
  if (value === 'failed') return '失败';
  return '未检测';
}

function healthTagType(value: string): 'success' | 'warning' | 'error' | 'default' {
  if (value === 'normal') return 'success';
  if (value === 'abnormal') return 'warning';
  if (value === 'failed') return 'error';
  return 'default';
}

function healthBadgeClass(value: string): string {
  if (value === 'normal') return 'is-success';
  if (value === 'abnormal') return 'is-warning';
  if (value === 'failed') return 'is-danger';
  return 'is-muted';
}

/** 表格头像方块取站点名前两个字：中文取汉字，英文转大写。 */
function accountAvatarText(name: string): string {
  const value = (name || '').trim();
  if (!value) return '--';
  const chars = Array.from(value);
  return /^[一-龥]/.test(value)
    ? chars.slice(0, 2).join('')
    : chars.slice(0, 2).join('').toUpperCase();
}

/** 账号副标题展示站点域名，无法解析时退回原始地址。 */
function siteHostLabel(url: string): string {
  if (!url) return '-';
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function statusLabel(value: PublicCheckinStatus): string {
  if (value === 'success') return '成功';
  if (value === 'failed') return '失败';
  return '跳过';
}

function statusTagType(value: PublicCheckinStatus): 'success' | 'warning' | 'error' {
  if (value === 'success') return 'success';
  if (value === 'failed') return 'error';
  return 'warning';
}

function hasDailyBalanceDisplay(account: PublicCheckinAccount): boolean {
  const amount = account.dailyBalanceDisplayAmount;
  return account.dailyBalanceDisplayMode !== 'none'
    && typeof amount === 'number'
    && Number.isFinite(amount)
    && amount > 0;
}

function formatDailyBalanceDisplay(account: PublicCheckinAccount): string {
  if (!hasDailyBalanceDisplay(account)) return '';
  const amount = Math.abs(account.dailyBalanceDisplayAmount || 0);
  const sign = account.dailyBalanceDisplayMode === 'usage' ? '-' : '+';
  return `${sign}${formatMoney(amount)}`;
}

function dailyBalanceDisplayTitle(account: PublicCheckinAccount): string {
  if (account.dailyBalanceDisplayMode === 'usage') return '今日已用';
  if (account.dailyBalanceDisplayMode === 'reward') return '今日签到奖励';
  return '';
}

function dailyBalanceDisplayClass(account: PublicCheckinAccount): string {
  if (account.dailyBalanceDisplayMode === 'usage') return 'is-usage';
  if (account.dailyBalanceDisplayMode === 'reward') return 'is-reward';
  return '';
}

function formatAnnouncementTime(value: number | null | undefined): string {
  return formatTime(value);
}

function formatAnnouncementUnreadCount(count: number): string {
  if (count > 99) return '99+';
  return String(Math.max(0, count));
}

function announcementLevelLabel(level: PublicCheckinAnnouncement['level']): string {
  if (level === 'warning') return '系统公告';
  if (level === 'error') return '重要公告';
  return '通知';
}

function announcementLevelTagType(level: PublicCheckinAnnouncement['level']): 'info' | 'warning' | 'error' {
  if (level === 'warning') return 'warning';
  if (level === 'error') return 'error';
  return 'info';
}

function renderAnnouncementHtml(content: string): string {
  return renderPublicCheckinAnnouncementContent(content);
}

function resetExpandedAnnouncements(items: PublicCheckinAnnouncement[]): void {
  const nextExpanded = new Set<number>();
  if (items.length > 0) {
    nextExpanded.add(items[0].id);
  }
  expandedAnnouncementIds.value = nextExpanded;
}

function isAnnouncementExpanded(id: number): boolean {
  return expandedAnnouncementIds.value.has(id);
}

function toggleAnnouncementExpanded(id: number): void {
  const next = new Set(expandedAnnouncementIds.value);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  expandedAnnouncementIds.value = next;
}

function toErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function cloneAnnouncements(items: PublicCheckinAnnouncement[]): PublicCheckinAnnouncement[] {
  return items.map((item) => ({ ...item }));
}

function cacheAnnouncements(siteId: number, items: PublicCheckinAnnouncement[]): void {
  announcementCache.set(siteId, cloneAnnouncements(items));
}

function readCachedAnnouncements(siteId: number): PublicCheckinAnnouncement[] {
  return cloneAnnouncements(announcementCache.get(siteId) || []);
}

function isCurrentAnnouncementSession(sessionId: number): boolean {
  return sessionId === announcementSessionId;
}

function isAccountBusy(accountId: number): boolean {
  return busyAccountId.value === accountId;
}

function isAccountActionLoading(accountId: number, action: PublicCheckinBusyAction): boolean {
  return busyAccountId.value === accountId && busyAccountAction.value === action;
}

function resetAccountForm(): void {
  accountForm.siteName = '';
  accountForm.siteUrl = '';
  accountForm.key = '';
  accountForm.platformUserId = '';
  accountForm.checkinEnabled = true;
  accountForm.useProxy = true;
  accountForm.anyRouterMode = 'checkin';
  anyCheckinFeedback.value = null;
}

function resetGladosForm(): void {
  gladosForm.label = '';
  gladosForm.cookie = '';
  gladosForm.checkinEnabled = true;
  gladosForm.exchangeEnabled = false;
  gladosForm.useProxy = false;
  gladosForm.exchangePlan = 'plan500';
}

function resetDian115Form(): void {
  Object.assign(dian115Form, { label: '', apiId: '', apiHash: '', phone: '', checkinMode: 'lucky', checkinEnabled: false, wheelEnabled: false, useProxy: false });
}

function openCreateModal(): void {
  resetAccountModalContext();
  accountModalVisible.value = true;
}

function openPokemonModal(): void {
  resetAccountModalContext();
  accountKind.value = 'pokemon';
  accountKindLocked.value = true;
  accountModalVisible.value = true;
}

/** 弹框的唯一复位入口：所有打开路径都必须先经过这里，避免 editing* 引用跨次残留。 */
function resetAccountModalContext(): void {
  editingAccount.value = null;
  editingGladosAccount.value = null;
  editingDian115Account.value = null;
  accountKind.value = 'public';
  accountKindLocked.value = false;
  resetAccountForm();
  resetGladosForm();
  resetDian115Form();
}

async function loadPokemonAccounts(): Promise<void> {
  pokemonLoading.value = true;
  try {
    pokemonAccounts.value = await api.listPokemonRenewalAccounts();
  } catch (error) {
    handleApiError(error);
  } finally {
    pokemonLoading.value = false;
  }
}

function handlePokemonAccountsChanged(items: PokemonRenewalAccount[]): void {
  pokemonAccounts.value = items;
  if (!items.length) accountPage.value = Math.min(accountPage.value, accountPageCount.value);
}

async function loadGladosAccounts(): Promise<void> {
  gladosLoading.value = true;
  try {
    gladosAccounts.value = await api.listGladosCheckinAccounts();
  } catch (error) {
    handleApiError(error);
  } finally {
    gladosLoading.value = false;
  }
}

async function loadDian115Accounts(): Promise<void> {
  dian115Loading.value = true;
  try {
    dian115Accounts.value = await api.listDian115CheckinAccounts();
  } catch (error) {
    handleApiError(error);
  } finally {
    dian115Loading.value = false;
  }
}

// 操作后的静默刷新：只更新数据，不切换整表 loading 态，避免表格整体闪一下
async function reloadGladosAccounts(): Promise<void> {
  try {
    gladosAccounts.value = await api.listGladosCheckinAccounts();
  } catch (error) {
    handleApiError(error);
  }
}

async function reloadDian115Accounts(): Promise<void> {
  try {
    dian115Accounts.value = await api.listDian115CheckinAccounts();
  } catch (error) {
    handleApiError(error);
  }
}

type GladosBusyAction = 'test' | 'checkin' | 'balance';
const gladosBusyByAccount = ref<Record<number, GladosBusyAction | null>>({});

function gladosBusyIs(account: GladosCheckinAccount, action: 'test' | 'checkin' | 'balance' | 'any'): boolean {
  const current = gladosBusyByAccount.value[account.id] ?? null;
  if (action === 'any') return current !== null;
  return current === action;
}

async function withGladosBusy(accountId: number, action: GladosBusyAction, task: () => Promise<void>): Promise<void> {
  if (gladosBusyByAccount.value[accountId]) return;
  gladosBusyByAccount.value = { ...gladosBusyByAccount.value, [accountId]: action };
  try {
    await task();
  } finally {
    gladosBusyByAccount.value = { ...gladosBusyByAccount.value, [accountId]: null };
  }
}

function gladosHealthState(account: GladosCheckinAccount): 'normal' | 'abnormal' | 'failed' | 'unknown' {
  if (account.status === 'error') return 'failed';
  if (account.status === 'disabled') return 'unknown';
  if (account.lastStatus === 'repeat') return 'normal';
  if (account.lastStatus === 'success') return 'normal';
  if (account.lastStatus === 'failed') return 'abnormal';
  if (account.points == null && account.lastRunAt == null) return 'unknown';
  return 'normal';
}

function gladosHealthLabel(account: GladosCheckinAccount): string {
  return healthLabel(gladosHealthState(account));
}

function gladosHealthMessage(account: GladosCheckinAccount): string {
  if (account.status === 'error' && account.lastError) return account.lastError;
  return account.lastMessage || '-';
}

function formatGladosDate(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 余额列宽度有限，同年到期时省略年份；完整日期仍保留在 title 提示里。 */
function formatGladosDateCompact(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const short = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return date.getFullYear() === new Date().getFullYear() ? short : `${date.getFullYear()}-${short}`;
}

function gladosLeftDaysText(account: GladosCheckinAccount): string {
  const parts: string[] = [];
  if (account.leftDays != null) parts.push(`${account.leftDays} 天`);
  if (account.expiresAt != null) parts.push(`${formatGladosDateCompact(account.expiresAt)} 到期`);
  return parts.join(' · ') || '-';
}

function gladosExpiryTitle(account: GladosCheckinAccount): string {
  if (account.expiresAt == null) return '剩余有效天数';
  return `剩余有效天数，到期时间 ${formatGladosDate(account.expiresAt)}`;
}

/** 站点自身也是按 1 GiB 换算展示，这里保持一致。 */
function gladosTrafficText(account: GladosCheckinAccount): string {
  const limit = account.trafficLimitGb;
  if (account.trafficUsedBytes == null && limit == null) return '-';
  const usedGb = account.trafficUsedBytes == null
    ? null
    : account.trafficUsedBytes / 1_073_741_824;
  const usedText = usedGb == null
    ? '-'
    : String(Number(usedGb.toFixed(2)));
  return limit == null ? `${usedText} GB` : `${usedText} / ${limit} GB`;
}

async function copyGladosSubscription(account: GladosCheckinAccount): Promise<void> {
  const url = account.subscriptionUrl;
  if (!url) return;
  const copied = await copyToClipboard(url);
  if (copied) message.success('已复制订阅链接');
  else message.error('复制失败，请手动复制');
}

async function openEditGladosModal(row: GladosCheckinAccount): Promise<void> {
  resetAccountModalContext();
  editingGladosAccount.value = row;
  accountKind.value = 'glados';
  accountKindLocked.value = true;
  gladosForm.label = row.label;
  gladosForm.cookie = '';
  gladosForm.checkinEnabled = row.checkinEnabled;
  gladosForm.exchangeEnabled = row.exchangeEnabled;
  gladosForm.useProxy = row.useProxy;
  gladosForm.exchangePlan = row.exchangePlan || 'plan500';
  accountModalVisible.value = true;
  try {
    const credential = await api.getGladosCheckinCredential(row.id);
    gladosForm.cookie = credential.cookie;
  } catch (error) {
    handleApiError(error);
  }
}

async function submitGladosAccount(): Promise<void> {
  if (!gladosForm.label.trim()) {
    message.warning('请输入账号名称');
    return;
  }
  if (!editingGladosAccount.value && !gladosForm.cookie.trim()) {
    message.warning('请输入 GLaDOS Cookie');
    return;
  }
  try {
    if (editingGladosAccount.value) {
      const payload: Parameters<typeof api.updateGladosCheckinAccount>[1] = {
        label: gladosForm.label.trim(),
        checkinEnabled: gladosForm.checkinEnabled,
        exchangeEnabled: gladosForm.exchangeEnabled,
        useProxy: gladosForm.useProxy,
        exchangePlan: gladosForm.exchangeEnabled ? gladosForm.exchangePlan : null
      };
      if (gladosForm.cookie.trim()) payload.cookie = gladosForm.cookie.trim();
      await api.updateGladosCheckinAccount(editingGladosAccount.value.id, payload);
    } else {
      await api.createGladosCheckinAccount({
        label: gladosForm.label.trim(),
        cookie: gladosForm.cookie.trim(),
        checkinEnabled: gladosForm.checkinEnabled,
        exchangeEnabled: gladosForm.exchangeEnabled,
        useProxy: gladosForm.useProxy,
        exchangePlan: gladosForm.exchangeEnabled ? gladosForm.exchangePlan : undefined
      });
    }
    accountModalVisible.value = false;
    await reloadGladosAccounts();
  } catch (error) {
    message.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function submitDian115Account(): Promise<void> {
  if (dian115Saving.value) return;
  if (!dian115Form.label.trim()) {
    message.warning('请输入账号名称');
    return;
  }
  if (!/^\d+$/.test(dian115Form.apiId)) {
    message.warning('请输入有效的 api_id');
    return;
  }
  if (!editingDian115Account.value?.apiHashConfigured && !dian115Form.apiHash.trim()) {
    message.warning('请输入 api_hash');
    return;
  }
  dian115Saving.value = true;
  try {
    const payload = {
      label: dian115Form.label.trim(),
      apiId: Number(dian115Form.apiId),
      apiHash: dian115Form.apiHash.trim() || undefined,
      phone: dian115Form.phone.trim() || undefined,
      wheelEnabled: dian115Form.wheelEnabled,
      checkinMode: dian115Form.checkinMode,
      checkinEnabled: dian115Form.checkinEnabled,
      useProxy: dian115Form.useProxy
    };
    const saved = editingDian115Account.value
      ? await api.updateDian115CheckinAccount(editingDian115Account.value.id, payload)
      : await api.createDian115CheckinAccount({ ...payload, apiHash: dian115Form.apiHash.trim() });
    editingDian115Account.value = saved;
    if (!dian115Form.apiHash) {
      const credential = await api.getDian115CheckinCredential(saved.id);
      dian115Form.apiHash = credential.apiHash;
    }
    dian115Form.phone = saved.telegramPhone || '';
    dian115Form.checkinEnabled = saved.checkinEnabled;
    dian115Form.wheelEnabled = saved.wheelEnabled;
    accountKindLocked.value = true;
    message.success(saved.telegramConnected ? '配置已保存' : '配置已保存，请连接 Telegram');
    await reloadDian115Accounts();
  } catch (error) {
    handleApiError(error);
  } finally {
    dian115Saving.value = false;
  }
}
async function refreshDian115Connection(): Promise<void> {
  await reloadDian115Accounts();
  const id = editingDian115Account.value?.id;
  if (id) {
    const row = dian115Accounts.value.find(a => a.id === id);
    if (row) {
      editingDian115Account.value = row;
      dian115Form.checkinEnabled = row.checkinEnabled;
      dian115Form.phone = row.telegramPhone || '';
      dian115Form.wheelEnabled = row.wheelEnabled;
    }
  }
}
async function testDian115Connection(): Promise<void> {
  if (!editingDian115Account.value) {
    message.warning('请先保存配置并连接 Telegram');
    return;
  }
  connectionTesting.value = true;
  try {
    const result = await api.testDian115Connection(editingDian115Account.value.id);
    if (result.success) message.success(`连接正常 · ${result.nickname || 'Telegram'} · ${result.points ?? '未知'} 积分`);
    else message.error(result.message);
    await refreshDian115Connection();
  } catch (error) {
    handleApiError(error);
  } finally {
    connectionTesting.value = false;
  }
}

type Dian115BusyAction = 'test' | 'checkin' | 'balance';
const dian115BusyByAccount = ref<Record<number, Dian115BusyAction | null>>({});

function dian115BusyIs(account: Dian115CheckinAccount, action: 'test' | 'checkin' | 'balance' | 'any'): boolean {
  const current = dian115BusyByAccount.value[account.id] ?? null;
  if (action === 'any') return current !== null;
  return current === action;
}

async function withDian115Busy(accountId: number, action: Dian115BusyAction, task: () => Promise<void>): Promise<void> {
  if (dian115BusyByAccount.value[accountId]) return;
  dian115BusyByAccount.value = { ...dian115BusyByAccount.value, [accountId]: action };
  try {
    await task();
  } finally {
    dian115BusyByAccount.value = { ...dian115BusyByAccount.value, [accountId]: null };
  }
}

function dian115HealthState(account: Dian115CheckinAccount): 'normal' | 'abnormal' | 'failed' | 'unknown' {
  if (account.status === 'error') return 'failed';
  if (account.status === 'disabled') return 'unknown';
  if (account.lastStatus === 'repeat') return 'normal';
  if (account.lastStatus === 'success') return 'normal';
  if (account.lastStatus === 'failed') return 'abnormal';
  if (account.points == null && account.lastRunAt == null) return 'unknown';
  return 'normal';
}

function dian115HealthLabel(account: Dian115CheckinAccount): string {
  return healthLabel(dian115HealthState(account));
}

function dian115HealthMessage(account: Dian115CheckinAccount): string {
  if (account.status === 'error' && account.lastError) return account.lastError;
  return account.lastMessage || '-';
}

async function openEditDian115Modal(row: Dian115CheckinAccount): Promise<void> {
  resetAccountModalContext();
  editingDian115Account.value = row;
  accountKind.value = 'dian115';
  accountKindLocked.value = true;
  Object.assign(dian115Form, {
    label: row.label,
    apiId: row.apiId ? String(row.apiId) : '',
    apiHash: '',
    phone: row.telegramPhone || '',
    wheelEnabled: row.wheelEnabled,
    checkinMode: row.checkinMode,
    checkinEnabled: row.checkinEnabled,
    useProxy: row.useProxy
  });
  accountModalVisible.value = true;
  try {
    const credential = await api.getDian115CheckinCredential(row.id);
    dian115Form.apiHash = credential.apiHash;
    dian115Form.phone = credential.phone || '';
  } catch (error) {
    handleApiError(error);
  }
}

async function testDian115Row(row: Dian115CheckinAccount): Promise<void> {
  await withDian115Busy(row.id, 'test', async () => {
    try {
      const result = await api.testDian115Connection(row.id);
      if (result.success) {
        const who = result.nickname || result.email || '未知用户';
        const points = result.points != null ? `${result.points} 积分` : '积分未知';
        message.success(`连接正常 · ${who} · ${points}`);
      } else {
        message.error(result.message || '连接失败');
      }
      await reloadDian115Accounts();
    } catch (error) {
      handleApiError(error);
    }
  });
}

async function runDian115AccountCheckin(row: Dian115CheckinAccount): Promise<void> {
  await withDian115Busy(row.id, 'checkin', async () => {
    try {
      const run = await api.runDian115Checkin(row.id);
      if (run.result.success) message.success(run.result.rewardNote || '今日签到已确认');
      else message.error(run.result.errorMessage || '签到结果未确认');
      await reloadDian115Accounts();
    } catch (error) {
      handleApiError(error);
    }
  });
}

async function refreshDian115AccountBalance(row: Dian115CheckinAccount): Promise<void> {
  await withDian115Busy(row.id, 'balance', async () => {
    try {
      const result = await api.refreshDian115Balance(row.id);
      if (!result.success) {
        message.error(result.message || '刷新失败');
      }
      await reloadDian115Accounts();
    } catch (error) {
      handleApiError(error);
    }
  });
}

function confirmDeleteDian115(row: Dian115CheckinAccount): void {
  dialog.warning({
    title: '删除 dian115 账号',
    content: `确认删除「${row.label}」？删除后签到记录将一并清除。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      try {
        await api.deleteDian115CheckinAccount(row.id);
        message.success('已删除');
        await reloadDian115Accounts();
      } catch (error) {
        handleApiError(error);
      }
    }
  });
}

async function testGladosConnection(): Promise<void> {
  if (!editingGladosAccount.value) {
    message.warning('请先在弹框内新增并保存 GLaDOS 账号，再进行检测');
    return;
  }
  connectionTesting.value = true;
  try {
    const result = await api.testGladosConnection(editingGladosAccount.value.id);
    if (result.success) {
      const days = result.leftDays != null ? `${result.leftDays} 天` : '未知';
      const points = result.points != null ? `${result.points} 积分` : '未知';
      message.success(`连接正常 · 剩余 ${days} · ${points}`);
    } else {
      message.error(result.message || '连接失败');
    }
    await reloadGladosAccounts();
  } catch (error) {
    handleApiError(error);
  } finally {
    connectionTesting.value = false;
  }
}

async function testGladosRow(row: GladosCheckinAccount): Promise<void> {
  await withGladosBusy(row.id, 'test', async () => {
    try {
      const result = await api.testGladosConnection(row.id);
      if (result.success) {
        const days = result.leftDays != null ? `${result.leftDays} 天` : '未知';
        const points = result.points != null ? `${result.points} 积分` : '未知';
        message.success(`连接正常 · 剩余 ${days} · ${points}`);
      } else {
        message.error(result.message || '连接失败');
      }
      await reloadGladosAccounts();
    } catch (error) {
      handleApiError(error);
    }
  });
}

async function runGladosAccountCheckin(row: GladosCheckinAccount): Promise<void> {
  await withGladosBusy(row.id, 'checkin', async () => {
    try {
      await api.runGladosCheckin(row.id);
      await reloadGladosAccounts();
    } catch (error) {
      handleApiError(error);
    }
  });
}

async function refreshGladosAccountBalance(row: GladosCheckinAccount): Promise<void> {
  await withGladosBusy(row.id, 'balance', async () => {
    try {
      const result = await api.refreshGladosBalance(row.id);
      if (!result.success) {
        message.error(result.message || '刷新失败');
      }
      await reloadGladosAccounts();
    } catch (error) {
      handleApiError(error);
    }
  });
}

function confirmDeleteGlados(row: GladosCheckinAccount): void {
  dialog.warning({
    title: '删除 GLaDOS 账号',
    content: `确认删除「${row.label}」？删除后签到与兑换记录将一并清除。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      try {
        await api.deleteGladosCheckinAccount(row.id);
        message.success('已删除');
        await reloadGladosAccounts();
      } catch (error) {
        handleApiError(error);
      }
    }
  });
}

async function openEditModal(row: PublicCheckinAccount): Promise<void> {
  resetAccountModalContext();
  editingAccount.value = row;
  accountKind.value = 'public';
  accountKindLocked.value = true;
  accountForm.siteName = row.site.name;
  accountForm.siteUrl = row.site.url;
  accountForm.checkinEnabled = row.checkinEnabled;
  accountForm.useProxy = row.useProxy;
  accountForm.anyRouterMode = row.anyRouterMode || 'visit';
  accountForm.key = '';
  accountForm.platformUserId = '';
  accountModalVisible.value = true;
  try {
    const credential = await api.getPublicCheckinCredential(row.id);
    if (credential.credential.type === 'cookie') {
      accountForm.key = [
        `Cookie: ${credential.credential.cookie || ''}`,
        credential.credential.accessToken ? `Authorization: Bearer ${credential.credential.accessToken}` : ''
      ].filter(Boolean).join('\n');
    }
    if (credential.credential.type === 'access_token') accountForm.key = credential.credential.accessToken || '';
    if (credential.credential.type === 'password') {
      accountForm.key = JSON.stringify({
        username: credential.credential.username || '',
        password: credential.credential.password || ''
      });
    }
    accountForm.platformUserId = credential.credential.platformUserId ? String(credential.credential.platformUserId) : '';
  } catch (error) {
    handleApiError(error);
  }
}

async function submitAccount(): Promise<void> {
  try {
    const payload = buildPayload({
      ...accountForm,
      editing: Boolean(editingAccount.value),
      currentCredentialType: editingAccount.value?.credentialType,
      currentAnyRouterMode: editingAccount.value?.anyRouterMode
    });
    const ok = await saveAccount(payload, editingAccount.value?.id);
    if (ok) accountModalVisible.value = false;
  } catch (error) {
    message.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function testFormConnection(): Promise<void> {
  connectionTesting.value = true;
  try {
    const payload = buildPayload({
      ...accountForm,
      editing: false
    });
    const result = await api.testPublicCheckinConnection({
      site: payload.site,
      credentialType: payload.credentialType,
      credential: payload.credential,
      useProxy: payload.useProxy
    });
    if (anyNewCheckin.value) {
      const info = result.checkinInfo;
      anyCheckinFeedback.value = {
        success: result.success,
        title: result.success ? (info?.checkedInToday ? '连接有效 · 今日已签到' : '接口已启用 · 今日待签到') : '签到检测未通过',
        detail: result.success
          ? `当前余额 ${formatMoney(result.balance)}${info?.rewardToday != null ? `，今日签到奖励 ${formatMoney(info.rewardToday)}` : ''}。${info?.checkedInToday ? '自动任务会核对状态，避免重复领取。' : '保存并启用后将按执行计划自动领取。'}`
          : result.errorMessage || '请检查访问令牌与权限'
      };
    }
    if (result.credential?.type === 'cookie') {
      accountForm.key = [
        `Cookie: ${result.credential.cookie || ''}`,
        result.credential.accessToken ? `Authorization: Bearer ${result.credential.accessToken}` : ''
      ].filter(Boolean).join('\n');
    }
    (result.success ? message.success : message.error)(
      result.success ? `连接成功，余额：${formatMoney(result.balance)}` : `连接失败：${result.errorMessage || '未知原因'}`
    );
  } catch (error) {
    message.error(error instanceof Error ? error.message : '检测失败');
    if (anyNewCheckin.value) anyCheckinFeedback.value = { success: false, title: '签到检测未通过', detail: error instanceof Error ? error.message : '请检查配置' };
  } finally {
    connectionTesting.value = false;
  }
}

function confirmDelete(row: PublicCheckinAccount): void {
  dialog.warning({
    title: '删除账号',
    content: `确认删除公益站「${row.site.name}」？`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: () => {
      void deleteAccount(row.id);
    }
  });
}

async function openLogModal(): Promise<void> {
  logModalVisible.value = true;
  await refreshLogs();
}

async function loadAnnouncementsFromStore(account: PublicCheckinAccount, sessionId: number, showLoading: boolean): Promise<void> {
  if (showLoading) {
    announcementsLoading.value = true;
  }

  try {
    const items = await api.listPublicCheckinAnnouncements(account.id);
    if (!isCurrentAnnouncementSession(sessionId) || announcementSyncedSessionId === sessionId) {
      return;
    }
    cacheAnnouncements(account.siteId, items);
    announcements.value = cloneAnnouncements(items);
    resetExpandedAnnouncements(items);
    announcementSyncedSessionId = sessionId;
    announcementError.value = '';
  } catch (error) {
    if (!isCurrentAnnouncementSession(sessionId)) {
      return;
    }
    if (announcements.value.length === 0) {
      announcementError.value = toErrorMessage(error, '读取本地公告失败');
    }
  } finally {
    if (showLoading && isCurrentAnnouncementSession(sessionId)) {
      announcementsLoading.value = false;
    }
  }
}

async function markAnnouncementFeedRead(account: PublicCheckinAccount, sessionId: number): Promise<void> {
  try {
    await api.markPublicCheckinAnnouncementsRead(account.id);
    if (!isCurrentAnnouncementSession(sessionId)) {
      return;
    }
    const readAt = Math.floor(Date.now() / 1000);
    const next = announcements.value.map((item) => ({
      ...item,
      readAt: item.readAt || readAt
    }));
    announcements.value = next;
    cacheAnnouncements(account.siteId, next);
  } catch (error) {
    if (isCurrentAnnouncementSession(sessionId)) {
      announcementError.value = toErrorMessage(error, '公告已同步，但标记已读失败');
    }
  } finally {
    try {
      await reloadSummary();
    } catch (error) {
      handleApiError(error);
    }
  }
}

async function syncAnnouncementsForAccount(
  account: PublicCheckinAccount,
  options: {
    sessionId?: number;
    showMessage?: boolean;
  } = {}
): Promise<void> {
  const sessionId = options.sessionId ?? announcementSessionId;
  announcementsSyncing.value = true;

  try {
    const items = await api.syncPublicCheckinAnnouncements(account.id);
    if (!isCurrentAnnouncementSession(sessionId)) {
      return;
    }
    cacheAnnouncements(account.siteId, items);
    announcements.value = cloneAnnouncements(items);
    resetExpandedAnnouncements(items);
    announcementError.value = '';
    await markAnnouncementFeedRead(account, sessionId);
    if (options.showMessage && isCurrentAnnouncementSession(sessionId)) {
      message.success('公告已同步');
    }
  } catch (error) {
    if (!isCurrentAnnouncementSession(sessionId)) {
      return;
    }
    const nextMessage = toErrorMessage(error, '同步公告失败');
    announcementError.value = nextMessage;
    if (options.showMessage) {
      message.error(nextMessage);
    }
  } finally {
    if (isCurrentAnnouncementSession(sessionId)) {
      announcementsSyncing.value = false;
    }
  }
}

function openAnnouncementsModal(account: PublicCheckinAccount): void {
  announcementModalAccount.value = account;
  announcementsModalVisible.value = true;
  announcementError.value = '';

  const cached = readCachedAnnouncements(account.siteId);
  announcements.value = cached;
  resetExpandedAnnouncements(cached);
  announcementsLoading.value = cached.length === 0;

  const sessionId = ++announcementSessionId;
  announcementSyncedSessionId = null;
  void loadAnnouncementsFromStore(account, sessionId, cached.length === 0);
  void syncAnnouncementsForAccount(account, { sessionId });
}

async function syncAnnouncementsManually(): Promise<void> {
  if (!announcementModalAccount.value) {
    return;
  }
  await syncAnnouncementsForAccount(announcementModalAccount.value, { showMessage: true });
}

function openSettingsModal(): void {
  Object.assign(settingsForm, settings);
  settingsSubmitted.value = false;
  schedulerStatus.value = null;
  schedulerStatusError.value = '';
  settingsForm.checkinCron = settings.checkinCron;
  settingsForm.checkinTime = settings.checkinTime;
  settingsForm.timezone = settings.timezone;
  settingsForm.announcementPollingIntervalMinutes = settings.announcementPollingIntervalMinutes;
  settingsModalVisible.value = true;
}

function toUnixStart(value: number | null): number | undefined {
  return value ? Math.floor(new Date(value).setHours(0, 0, 0, 0) / 1000) : undefined;
}

function toUnixEnd(value: number | null): number | undefined {
  return value ? Math.floor(new Date(value).setHours(23, 59, 59, 999) / 1000) : undefined;
}

async function refreshLogs(): Promise<void> {
  const params = {
    accountId: logFilters.accountId || undefined,
    status: logFilters.status || undefined,
    startAt: toUnixStart(logFilters.startDate),
    endAt: toUnixEnd(logFilters.endDate),
    limit: logPageSize,
    offset: (logPage.value - 1) * logPageSize
  };
  if (logSource.value === 'glados') {
    try {
      const response = await api.listGladosCheckinLogs(params);
      gladosLogs.items = response.items;
      gladosLogs.total = response.total;
      gladosLogs.limit = response.limit;
      gladosLogs.offset = response.offset;
    } catch (error) {
      handleApiError(error);
    }
    return;
  }
  if (logSource.value === 'dian115') {
    try {
      const response = await api.listDian115CheckinLogs(params);
      dian115Logs.items = response.items;
      dian115Logs.total = response.total;
      dian115Logs.limit = response.limit;
      dian115Logs.offset = response.offset;
    } catch (error) {
      handleApiError(error);
    }
    return;
  }
  await loadLogs(params);
}

function setAccountPage(page: number): void {
  accountPage.value = page;
}

async function setLogPage(page: number): Promise<void> {
  logPage.value = page;
  await refreshLogs();
}

async function resetLogFilters(): Promise<void> {
  logFilters.accountId = null;
  logFilters.status = null;
  logFilters.startDate = null;
  logFilters.endDate = null;
  logPage.value = 1;
  await refreshLogs();
}

// 切换来源时账号筛选属于另一套 ID，必须清空；筛选条件变化统一回到第一页重新拉取。
watch(logSource, () => {
  logFilters.accountId = null;
});

watch(
  () => [logSource.value, logFilters.accountId, logFilters.status, logFilters.startDate, logFilters.endDate],
  () => {
    if (!logModalVisible.value) return;
    logPage.value = 1;
    void refreshLogs();
  }
);

async function submitSettings(): Promise<void> {
  settingsSubmitted.value = true;
  if (Object.values(settingsErrors.value).some(Boolean)) return;
  const ok = await saveSettings({ ...settingsForm });
  if (ok) settingsModalVisible.value = false;
}

onMounted(() => {
  void Promise.all([loadInitialData(), loadPokemonAccounts(), loadGladosAccounts(), loadDian115Accounts()]);
});

onBeforeUnmount(() => {
  if (scheduleStatusTimer) clearInterval(scheduleStatusTimer);
});
</script>

<style scoped>
/* 所有签到页弹窗统一圆角，避免各弹窗 inline 圆角不一致 */
:global(.n-card.public-checkin-modal) {
  border-radius: 16px !important;
}

:global(.settings-modal .n-card-content) {
  min-height: 0;
  padding: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
:global(.settings-modal .n-card-header),
:global(.settings-modal .n-card__footer) {
  flex-shrink: 0;
}

:global(.settings-modal .n-card-header) {
  padding: 14px 24px;
}

.panel-modal-header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.panel-modal-icon {
  display: flex;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: #eef2ff;
  color: #4f46e5;
}

.panel-modal-icon svg {
  width: 18px;
  height: 18px;
}

.panel-modal-titles {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.panel-modal-titles strong {
  color: #0f172a;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.3;
}

.panel-modal-titles small {
  color: #94a3b8;
  font-size: 12px;
  line-height: 1.4;
}

.settings-banner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 24px;
  border-bottom: 1px solid #dbeafe;
  background: #eff6ff;
  color: #1e40af;
  font-size: 13px;
  line-height: 1.5;
}

.settings-banner svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  margin-top: 2px;
}

/* naive-ui 的 .n-form 默认 flex 布局，这里显式覆盖成两列网格 */
.settings-form {
  display: grid !important;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  padding: 16px 24px 18px;
}

@media (max-width: 720px) {
  .settings-form {
    grid-template-columns: minmax(0, 1fr);
  }
}

.settings-form :deep(.n-form-item) {
  margin-bottom: 12px;
}

.settings-form :deep(.n-form-item:last-child) {
  margin-bottom: 0;
}

.settings-form :deep(.n-input),
.settings-form :deep(.n-base-selection) {
  --n-height: 36px;
}

.form-section {
  padding: 14px 16px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
}

.form-section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 12px;
  color: #0f172a;
  font-size: 14px;
  font-weight: 600;
}

.form-section-title svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  color: #4f46e5;
}

.form-hint {
  margin: 8px 0 0;
  color: #94a3b8;
  font-size: 12px;
  line-height: 1.6;
}

.schedule-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.schedule-fields :deep(.n-form-item) {
  margin-bottom: 0;
}

.schedule-status {
  padding: 12px 16px;
  border: 1px dashed #cbd5e1;
  border-radius: 10px;
  background: #f8fafc;
}

.schedule-status-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
}

.schedule-status-header strong {
  color: #334155;
  font-size: 13px;
  font-weight: 600;
}

.status-tag {
  padding: 2px 8px;
  border-radius: 4px;
  background: #e2e8f0;
  color: #475569;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}

.schedule-status-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
}

.schedule-status-body span {
  white-space: nowrap;
}

.schedule-status-empty {
  color: #94a3b8;
  font-size: 12px;
}

.settings-form :deep(.n-form-item-feedback--error) {
  color: var(--n-feedback-text-color-error, #d03050);
}

/* 主按钮统一为页面主色，避免与 naive-ui 默认绿色混用 */
:global(.public-checkin-modal .n-button--primary-type) {
  --n-color: #4f46e5 !important;
  --n-color-hover: #4338ca !important;
  --n-color-pressed: #3730a3 !important;
  --n-color-focus: #4338ca !important;
  --n-border: 1px solid #4f46e5 !important;
  --n-border-hover: 1px solid #4338ca !important;
  --n-border-pressed: 1px solid #3730a3 !important;
  --n-border-focus: 1px solid #4338ca !important;
  --n-text-color: #ffffff !important;
  --n-text-color-hover: #ffffff !important;
  --n-text-color-pressed: #ffffff !important;
  --n-text-color-focus: #ffffff !important;
}

@media (max-width: 480px) {
  .schedule-fields {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }

  .form-section {
    padding: 14px;
  }
}

:global(.console-main-flat:has(.public-checkin-page) .console-topbar-flat) {
  min-height: 82px;
  padding: 0 24px;
}

:global(.console-main-flat:has(.public-checkin-page) .console-content-flat) {
  padding: 32px;
  background: #f3f4f6;
}

.page-container {
  min-height: 100%;
  padding: 0;
  background-color: transparent;
}

.public-checkin-page {
  display: flex;
  /* 超宽屏下限制内容区最大宽度并居中，避免列宽被无限拉伸出现大片空白 */
  max-width: 1240px;
  margin-inline: auto;
  flex-direction: column;
  gap: 32px;
}

.checkin-panel {
  overflow: hidden;
  border: 1px solid #f1f5f9;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
}

.panel-toolbar {
  display: flex;
  min-height: 66px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px;
  border-bottom: 1px solid #f1f5f9;
  background: rgba(249, 250, 251, 0.8);
}

.toolbar-left,
.toolbar-right {
  display: flex;
  align-items: center;
}

.toolbar-left {
  gap: 12px;
}

.toolbar-right {
  gap: 8px;
}

.toolbar-divider {
  width: 1px;
  height: 24px;
  margin: 0 4px;
  background: #d1d5db;
}

.checkin-panel :deep(.n-button) {
  height: 36px;
  border-radius: 6px;
  font-weight: 600;
}

.checkin-panel :deep(.btn-add) {
  min-width: 109px;
  --n-color: #4f46e5 !important;
  --n-color-hover: #4338ca !important;
  --n-color-pressed: #3730a3 !important;
  --n-color-focus: #4338ca !important;
  --n-border: 1px solid #4f46e5 !important;
  --n-border-hover: 1px solid #4338ca !important;
  --n-border-pressed: 1px solid #3730a3 !important;
  --n-border-focus: 1px solid #4338ca !important;
}

.checkin-panel :deep(.btn-add .n-button__content::before) {
  content: '+';
  margin-right: 8px;
  font-size: 20px;
  font-weight: 700;
  line-height: 1;
}

.checkin-panel :deep(.btn-checkin) {
  min-width: 80px;
  --n-color: #ffffff !important;
  --n-color-hover: #f8fafc !important;
  --n-color-pressed: #f1f5f9 !important;
  --n-text-color: #0f172a !important;
  --n-text-color-hover: #0f172a !important;
  --n-border: 1px solid #cbd5e1 !important;
  --n-border-hover: 1px solid #94a3b8 !important;
  --n-border-pressed: 1px solid #94a3b8 !important;
}

.checkin-panel :deep(.btn-soft),
.checkin-panel :deep(.btn-outline) {
  --n-color: #ffffff !important;
  --n-color-hover: #f8fafc !important;
  --n-color-pressed: #f1f5f9 !important;
  --n-text-color: #0f172a !important;
  --n-text-color-hover: #0f172a !important;
  --n-border: 1px solid #cbd5e1 !important;
  --n-border-hover: 1px solid #94a3b8 !important;
  --n-border-pressed: 1px solid #94a3b8 !important;
}

.accounts-table-wrap {
  overflow-x: auto;
}

.accounts-table {
  width: 100%;
  min-width: 984px;
  table-layout: auto;
  border-collapse: collapse;
  text-align: left;
}

.accounts-table thead tr {
  border-bottom: 1px solid #e2e8f0;
  background: #f8fafc;
}

.accounts-table th {
  padding: 12px 18px;
  color: #64748b;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
}

.accounts-table .col-account {
  width: auto;
}

.accounts-table .col-asset {
  width: 128px;
}

.accounts-table .col-switch {
  width: 100px;
}

.accounts-table .col-status {
  width: 136px;
}

.accounts-table .col-notice {
  width: 158px;
}

.accounts-table .col-actions {
  width: 282px;
}

.accounts-table th:last-child,
.accounts-table td:last-child {
  text-align: right;
}

/* 宽屏下让各列同步舒展，避免余量全部堆在账号信息列内部 */
@media (min-width: 1400px) {
  .accounts-table .col-asset {
    width: 160px;
  }

  .accounts-table .col-switch {
    width: 128px;
  }

  .accounts-table .col-status {
    width: 168px;
  }

  .accounts-table .col-notice {
    width: 200px;
  }

  .accounts-table .col-actions {
    width: 320px;
  }

  .accounts-table th {
    padding: 12px 20px;
  }

  .accounts-table td {
    padding: 12px 20px;
  }
}

.accounts-table tbody tr {
  border-bottom: 1px solid #f1f5f9;
  transition: background-color 0.18s ease;
}

.accounts-table tbody tr:hover {
  background: #fafafa;
}

.accounts-table td {
  height: 68px;
  padding: 12px 18px;
  color: #0f172a;
  font-size: var(--text-sm);
  vertical-align: middle;
}

.table-empty {
  display: flex;
  min-height: 82px;
  align-items: center;
  justify-content: center;
  color: #94a3b8;
  font-size: var(--text-sm);
}

.account-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.row-avatar {
  display: inline-flex;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #f1f5f9;
  color: #475569;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.row-avatar.is-glados {
  border-color: #fde68a;
  background: #fffbeb;
  color: #b45309;
}

.row-avatar.is-dian115 {
  border-color: #e9d5ff;
  background: #f3e8ff;
  color: #7e22ce;
}

.row-avatar.is-pokemon {
  border-color: #cffafe;
  background: #ecfeff;
  color: #0e7490;
}

.account-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.account-name {
  overflow: hidden;
  color: #0f172a;
  font-size: var(--text-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-name--link {
  text-decoration: none;
  transition: color 0.18s ease;
}

.account-name--link:hover,
.account-name--link:focus-visible {
  color: #4f46e5;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.account-sub {
  overflow: hidden;
  color: #94a3b8;
  font-size: 12px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.asset-main {
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}

.asset-main strong {
  color: #0f172a;
  font-family: var(--font-number);
  font-size: var(--text-base);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.asset-unit {
  color: #94a3b8;
  font-size: 12px;
}

.asset-delta {
  font-size: 11px;
  font-weight: 600;
}

.asset-delta.is-up,
.asset-delta.is-reward {
  color: #16a34a;
}

.asset-delta.is-down,
.asset-delta.is-usage {
  color: #dc2626;
}

.asset-sub {
  overflow: hidden;
  color: #94a3b8;
  font-size: 12px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-empty {
  color: #cbd5e1;
  font-size: 13px;
}

.status-cell {
  display: flex;
  align-items: center;
  gap: 6px;
}

.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
}

.status-badge .dot {
  width: 6px;
  height: 6px;
  flex-shrink: 0;
  border-radius: 50%;
  background: currentColor;
}

.status-badge.is-success {
  background: #f0fdf4;
  color: #166534;
}

.status-badge.is-success .dot {
  background: #22c55e;
}

.status-badge.is-warning {
  background: #fffbeb;
  color: #b45309;
}

.status-badge.is-warning .dot {
  background: #f59e0b;
}

.status-badge.is-danger {
  background: #fef2f2;
  color: #991b1b;
}

.status-badge.is-danger .dot {
  background: #ef4444;
}

.status-badge.is-muted {
  background: #f1f5f9;
  color: #64748b;
}

.status-badge.is-muted .dot {
  background: #94a3b8;
}

.tip-icon {
  display: inline-flex;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #fef2f2;
  color: #ef4444;
  font-size: 11px;
  font-weight: 700;
  cursor: help;
}

.link-copy-btn {
  display: inline-flex;
  max-width: 100%;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
}

.link-copy-btn:hover {
  border-color: #cbd5e1;
  background: #eef2ff;
  color: #4f46e5;
}

.link-copy-btn svg,
.notice-btn svg {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}

.notice-btn {
  display: inline-flex;
  max-width: 100%;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid #fef3c7;
  border-radius: 6px;
  background: #fffbeb;
  color: #b45309;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.18s ease, border-color 0.18s ease;
}

.notice-btn:hover:not(:disabled) {
  border-color: #fde68a;
  background: #fef3c7;
}

.notice-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.notice-btn.has-unread {
  border-color: #fcd34d;
  background: #fef9c3;
  color: #92400e;
}

.muted-small {
  color: #475569;
  font-size: var(--text-xs);
  line-height: 16px;
}

.error-small {
  max-width: 260px;
  overflow: hidden;
  color: #dc2626;
  font-size: var(--text-xs);
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.action-group {
  display: flex;
  flex-wrap: nowrap;
  justify-content: flex-end;
  gap: 5px;
}

.action-group :deep(.row-btn) {
  position: relative;
  height: 28px;
  min-width: 40px;
  padding: 0 7px !important;
  border: 1px solid #e2e8f0 !important;
  border-radius: 6px;
  background: #ffffff !important;
  box-shadow: none !important;
  color: #334155 !important;
  font-size: 12px;
  font-weight: 500;
  transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
}

.action-group :deep(.row-btn:not(.n-button--disabled):hover) {
  border-color: #cbd5e1 !important;
  background: #f8fafc !important;
  color: #0f172a !important;
}

.action-group :deep(.row-btn:not(.n-button--disabled):focus-visible) {
  outline: 2px solid rgba(79, 70, 229, 0.18);
  outline-offset: 2px;
}

.action-group :deep(.row-btn.is-danger) {
  border-color: #fee2e2 !important;
  background: #fef2f2 !important;
  color: #dc2626 !important;
}

.action-group :deep(.row-btn.is-danger:not(.n-button--disabled):hover) {
  border-color: #fecaca !important;
  background: #fee2e2 !important;
  color: #b91c1c !important;
}

.action-group :deep(.row-btn .n-button__content) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.action-group :deep(.row-btn .row-btn-label) {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.action-group :deep(.row-btn.is-loading-pretty .row-btn-label) {
  opacity: 0;
  transform: translateY(3px);
}

/* 让 loading 图标层铺满整个按钮，绕开 naive-ui 给图标槽写死的 18px 尺寸 */
.action-group :deep(.row-btn.is-loading-pretty .n-button__icon) {
  position: absolute;
  inset: 0;
  width: 100% !important;
  height: 100% !important;
  max-width: none !important;
  margin: 0 !important;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* naive-ui 的图标插槽自带绝对定位与 18px 尺寸，重置成居中的静态块 */
.action-group :deep(.row-btn.is-loading-pretty .n-button__icon .n-icon-slot) {
  position: static !important;
  left: auto !important;
  top: auto !important;
  width: 14px !important;
  height: 14px !important;
  transform: none !important;
  display: flex;
  align-items: center;
  justify-content: center;
}

.action-group :deep(.row-btn.is-loading-pretty .n-base-loading),
.action-group :deep(.row-btn.is-loading-pretty .n-base-loading__transition-wrapper),
.action-group :deep(.row-btn.is-loading-pretty .n-base-loading__container) {
  width: 14px;
  height: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.action-group :deep(.row-btn.is-loading-pretty .n-base-loading__icon) {
  width: 14px;
  height: 14px;
}

.action-group :deep(.row-btn.n-button--disabled) {
  opacity: 0.65;
}

@media (prefers-reduced-motion: reduce) {
  .action-group :deep(.row-btn),
  .action-group :deep(.row-btn .row-btn-label) {
    transition: none;
    animation: none;
  }

  .action-group :deep(.row-btn.is-loading-pretty .row-btn-label) {
    opacity: 0;
    transform: none;
  }
}

.accounts-pagination {
  display: flex;
  min-height: 65px;
  align-items: center;
  justify-content: flex-end;
  padding: 16px 24px;
  border-top: 1px solid #f1f5f9;
}

.accounts-pagination :deep(.n-pagination-item),
.log-pagination :deep(.n-pagination-item) {
  min-width: 34px;
  height: 34px;
  border-radius: 7px;
}

.accounts-pagination :deep(.n-pagination-item--active),
.log-pagination :deep(.n-pagination-item--active) {
  background: #4f46e5 !important;
  color: #ffffff !important;
  border-color: #4f46e5 !important;
}

.announcements-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.announcements-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border: 1px solid rgba(226, 232, 240, 0.9);
  border-radius: 16px;
  background:
    linear-gradient(140deg, rgba(255, 255, 255, 0.96), rgba(238, 242, 255, 0.84)),
    radial-gradient(circle at top right, rgba(251, 146, 60, 0.1), transparent 45%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 14px 28px rgba(15, 23, 42, 0.06);
  backdrop-filter: blur(16px);
}

.announcements-toolbar-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}

.announcements-site {
  color: #0f172a;
  font-size: 15px;
  font-weight: var(--weight-bold);
}

.announcements-meta {
  color: #64748b;
  font-size: 13px;
  line-height: 1.5;
}

.announcements-toolbar :deep(.announcement-sync-btn) {
  min-width: 104px;
  height: 38px;
  border-radius: 999px;
  --n-color: #ffffff !important;
  --n-color-hover: #eef2ff !important;
  --n-color-pressed: #e0e7ff !important;
  --n-color-focus: #eef2ff !important;
  --n-text-color: #3730a3 !important;
  --n-text-color-hover: #312e81 !important;
  --n-border: 1px solid rgba(99, 102, 241, 0.22) !important;
  --n-border-hover: 1px solid rgba(99, 102, 241, 0.32) !important;
  --n-border-pressed: 1px solid rgba(99, 102, 241, 0.38) !important;
  --n-border-focus: 1px solid rgba(99, 102, 241, 0.38) !important;
}

.announcements-skeleton-list,
.announcements-list {
  display: flex;
  max-height: min(62vh, 620px);
  flex-direction: column;
  gap: 12px;
  overflow: auto;
  padding-right: 4px;
}

.announcement-skeleton-card {
  height: 126px;
  border-radius: 18px;
  background:
    linear-gradient(90deg, rgba(226, 232, 240, 0.72) 22%, rgba(248, 250, 252, 0.98) 50%, rgba(226, 232, 240, 0.72) 78%);
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.2s linear infinite;
}

@keyframes skeleton-shimmer {
  0% {
    background-position: 200% 0;
  }

  100% {
    background-position: -200% 0;
  }
}

.announcement-state {
  display: flex;
  min-height: 240px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  border: 1px dashed #cbd5e1;
  border-radius: 18px;
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.96), rgba(255, 255, 255, 0.9));
  padding: 28px 24px;
  text-align: center;
}

.announcement-state-error {
  border-color: #fdba74;
  background: linear-gradient(180deg, rgba(255, 247, 237, 0.92), rgba(255, 255, 255, 0.94));
}

.announcement-state__title {
  color: #0f172a;
  font-size: 16px;
  font-weight: var(--weight-bold);
}

.announcement-state__text {
  max-width: 460px;
  color: #64748b;
  font-size: var(--text-sm);
  line-height: 1.68;
}

.announcement-inline-error {
  border: 1px solid #fed7aa;
  border-radius: 14px;
  background: #fff7ed;
  padding: 12px 14px;
  color: #9a3412;
  font-size: 13px;
  line-height: 1.6;
}

.announcement-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 14px;
  border: 1px solid #e2e8f0;
  border-radius: 18px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.98), rgba(248, 250, 252, 0.94)),
    radial-gradient(circle at top right, rgba(79, 70, 229, 0.08), transparent 42%);
  padding: 18px;
  box-shadow: 0 16px 30px rgba(15, 23, 42, 0.06);
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}

.announcement-card::before {
  content: '';
  position: absolute;
  top: 18px;
  bottom: 18px;
  left: 0;
  width: 4px;
  border-radius: 999px;
  background: #6366f1;
}

.announcement-card.is-warning::before {
  background: #f59e0b;
}

.announcement-card.is-error::before {
  background: #ef4444;
}

.announcement-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 20px 32px rgba(15, 23, 42, 0.08);
}

.announcement-card__header,
.announcement-card__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.announcement-card__title-wrap {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
}

.announcement-card__toggle {
  border: 0;
  background: transparent;
  padding: 0;
  color: #4f46e5;
  font-size: 12px;
  font-weight: var(--weight-semibold);
  line-height: 1.4;
  cursor: pointer;
}

.announcement-card__toggle:hover,
.announcement-card__toggle:focus-visible {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.announcement-card__title {
  margin: 0;
  color: #0f172a;
  font-size: 16px;
  font-weight: var(--weight-bold);
  line-height: 1.4;
}

.announcement-card__meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.5;
}

.announcement-read-state {
  color: #475569;
  font-weight: var(--weight-semibold);
}

.announcement-read-state.is-unread {
  color: #ea580c;
}

.announcement-card__content {
  color: #334155;
  font-size: 14px;
  line-height: 1.55;
}

.announcement-card.is-collapsed .announcement-card__content {
  display: none;
}

.announcement-card__content :deep(p) {
  margin: 0 0 0.5em;
}

.announcement-card__content :deep(p:last-child) {
  margin-bottom: 0;
}

.announcement-card__content :deep(a) {
  color: #4f46e5;
  text-decoration: none;
}

.announcement-card__content :deep(a:hover),
.announcement-card__content :deep(a:focus-visible) {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.announcement-card__content :deep(ul),
.announcement-card__content :deep(ol) {
  margin: 0.35em 0 0.55em 1.25em;
  padding: 0;
}

.announcement-card__content :deep(li + li) {
  margin-top: 0.24em;
}

.announcement-card__content :deep(center) {
  margin: 0.35em 0;
}

.announcement-card__content :deep(br) {
  line-height: 1.15;
}

.announcement-card__content :deep(strong),
.announcement-card__content :deep(b) {
  color: #0f172a;
}

.announcement-card__content :deep(code) {
  border: 1px solid rgba(148, 163, 184, 0.26);
  border-radius: 6px;
  background: rgba(241, 245, 249, 0.9);
  padding: 0.08em 0.38em;
  color: #1e293b;
  font-family: var(--font-mono);
  font-size: 0.92em;
}

.announcement-card__content :deep(pre) {
  overflow: auto;
  max-width: 100%;
  margin: 0.5em 0;
  border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 10px;
  background: #f8fafc;
  padding: 10px 12px;
}

.announcement-card__content :deep(pre code) {
  display: block;
  border: 0;
  background: transparent;
  padding: 0;
  color: #0f172a;
  font-size: 13px;
  line-height: 1.5;
  white-space: pre;
}

.announcement-card__seen,
.announcement-card__source {
  color: #64748b;
  font-size: 12px;
  line-height: 1.5;
}

.announcement-card__source {
  color: #4f46e5;
  font-weight: var(--weight-semibold);
  text-decoration: none;
}

.announcement-card__source:hover,
.announcement-card__source:focus-visible {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.announcement-card__source.is-muted {
  color: #94a3b8;
}

.announcements-footer-note {
  max-width: 520px;
  color: #64748b;
  font-size: 13px;
  line-height: 1.58;
}

.account-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.any-account-form {
  --any-accent: #2563eb;
  --any-tint: #eff6ff;
  --any-ink: #0f172a;
  --any-muted: #475569;
  --any-line: #dbe4ef;
  gap: 14px;
}

.any-section-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.any-section-heading .form-section-title { margin: 0; }
.any-account-form .form-section-title svg { color: var(--any-accent); }
.any-service-label { color: var(--any-muted); font-size: 12px; }
.any-mode-options { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }

.any-mode-option {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 16px 14px;
  border: 1px solid var(--any-line);
  border-radius: 10px;
  cursor: pointer;
  background: #fff;
  transition: border-color 160ms ease, background-color 160ms ease;
}

.any-mode-option.is-selected { border-color: var(--any-accent); background: var(--any-tint); }
.any-mode-option:focus-within { outline: 3px solid #93c5fd; outline-offset: 3px; }
.any-mode-option input { width: 16px; height: 16px; margin: 3px 0 0; accent-color: var(--any-accent); flex-shrink: 0; }
.any-mode-option > span { display: flex; flex-direction: column; gap: 7px; }
.any-mode-option strong { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--any-ink); font-size: 14px; }
.any-mode-option strong small { padding: 2px 6px; border-radius: 4px; color: #1d4ed8; background: #dbeafe; font-size: 11px; font-weight: 500; }
.any-mode-option > span > span { color: var(--any-muted); font-size: 12px; line-height: 1.65; }
.any-automation { display: grid; gap: 14px; }
.any-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
.any-toggle-row + .any-toggle-row { padding-top: 14px; border-top: 1px solid var(--any-line); }
.any-toggle-row strong { color: var(--any-ink); font-size: 14px; font-weight: 500; }
.any-toggle-row p { margin: 4px 0 0; color: var(--any-muted); font-size: 12px; line-height: 1.65; }
.any-toggle-row :deep(.n-switch) { flex-shrink: 0; }

.any-checkin-feedback {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 14px 16px;
  border: 1px solid #bbf7d0;
  border-radius: 10px;
  background: #f0fdf4;
  color: #166534;
}
.any-checkin-feedback.is-error { border-color: #fecaca; background: #fef2f2; color: #991b1b; }
.any-feedback-icon { display: flex; flex-shrink: 0; margin-top: 2px; }
.any-feedback-icon svg { width: 18px; height: 18px; }
.any-checkin-feedback strong { font-size: 14px; font-weight: 600; }
.any-checkin-feedback p { margin: 5px 0 0; font-size: 12px; line-height: 1.65; }
.any-mode-badge { display: inline-block; margin-left: 8px; padding: 1px 6px; border-radius: 4px; color: #1d4ed8; background: #eff6ff; font-size: 11px; }

@media (prefers-reduced-motion: reduce) {
  .any-mode-option { transition: none; }
}

@media (max-width: 640px) {
  .any-mode-options { grid-template-columns: 1fr; }
  .any-mode-option { padding: 13px 14px; }
  .any-toggle-row { gap: 12px; }
}

.designed-form :deep(.n-form-item) {
  --n-label-height: 22px;
  --n-feedback-height: 18px;
}

.account-form :deep(.n-form-item) {
  margin-bottom: 16px;
}

.account-form :deep(.n-form-item:last-child) {
  margin-bottom: 0;
}

.designed-form :deep(.n-form-item-label) {
  padding-bottom: 6px;
  color: #374151;
  font-size: var(--text-sm);
  font-weight: var(--weight-semibold);
}

.designed-form :deep(.n-form-item-blank) {
  min-height: 36px;
}

.designed-form :deep(.n-input),
.designed-form :deep(.n-base-selection) {
  --n-height: 36px !important;
  --n-border-radius: 6px !important;
  --n-border: 1px solid #d1d5db !important;
  --n-border-hover: 1px solid #9ca3af !important;
  --n-border-focus: 1px solid #4f46e5 !important;
  --n-box-shadow-focus: 0 0 0 2px rgba(79, 70, 229, 0.12) !important;
}

.designed-form :deep(textarea.n-input__textarea-el) {
  line-height: 20px;
}

.designed-form :deep(.n-form-item-feedback-wrapper) {
  min-height: 18px;
  padding-top: 4px;
}

.designed-form :deep(.n-form-item-feedback) {
  color: #6b7280;
  font-size: var(--text-xs);
  line-height: 16px;
}

.switch-row {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;
  padding-top: 2px;
  color: #374151;
  font-size: var(--text-base);
}

/* 宝可梦类型不渲染 footer 内容，隐藏空的 footer 容器避免出现多余的空白条。 */
.account-modal :deep(.n-card__footer:empty) {
  display: none;
}

.modal-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
}

.modal-footer-actions {
  display: flex;
  gap: 12px;
}

.log-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.log-filters {
  display: grid;
  grid-template-columns: minmax(150px, 1.1fr) minmax(120px, 0.8fr) minmax(140px, 1fr) minmax(140px, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding: 12px;
  border: 1px solid #f1f5f9;
  border-radius: 8px;
  background: rgba(249, 250, 251, 0.8);
}

.log-filters :deep(.n-base-selection),
.log-filters :deep(.n-input),
.log-filters :deep(.n-button) {
  --n-height: 36px !important;
  --n-border-radius: 8px !important;
}

.log-table :deep(.n-data-table-th) {
  padding: 12px 16px !important;
  background: rgba(249, 250, 251, 0.5);
  color: #64748b;
  font-size: var(--text-xs);
  font-weight: var(--weight-bold);
}

.log-table :deep(.n-data-table-td) {
  padding: 14px 16px !important;
  color: #0f172a;
  font-size: var(--text-sm);
}

.log-account-name {
  display: block;
  max-width: 180px;
  overflow: hidden;
  color: #0f172a;
  font-weight: var(--weight-bold);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.log-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 48px;
  padding-top: 2px;
  color: #64748b;
  font-size: var(--text-sm);
}

:global(.public-checkin-modal.n-card) {
  overflow: hidden;
  border: 1px solid #f1f5f9;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.12);
}

:global(.announcements-modal.n-card) {
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.96), rgba(248, 250, 252, 0.94)),
    radial-gradient(circle at top right, rgba(99, 102, 241, 0.08), transparent 38%);
  backdrop-filter: blur(20px);
}

:global(.public-checkin-modal .n-card-header) {
  min-height: 58px;
  padding: 18px 24px 14px;
  border-bottom: 1px solid #f1f5f9;
}

:global(.public-checkin-modal .n-card-header__main) {
  color: #111827;
  font-size: var(--text-lg);
  font-weight: var(--weight-bold);
}

:global(.public-checkin-modal .n-card__content) {
  padding: 20px 24px;
}

:global(.public-checkin-modal .n-card__footer) {
  padding: 16px 24px;
  border-top: 1px solid #f1f5f9;
  background: rgba(249, 250, 251, 0.8);
}

:global(.public-checkin-modal .n-card__footer .n-button) {
  height: 36px;
  border-radius: 6px;
  font-weight: var(--weight-semibold);
}

.settings-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pokemon-summary-name {
  display: flex;
  align-items: center;
  gap: 9px;
  white-space: nowrap;
}

.pokemon-summary-mark {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border-radius: 9px;
  background: linear-gradient(145deg, #ebe9ff, #fff0dc);
  color: #6f55d9;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: .05em;
}

.glados-summary-row td {
  vertical-align: middle;
}

.glados-summary-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  margin-left: 8px;
  padding: 2px 7px;
  border-radius: 6px;
  background: linear-gradient(145deg, #e7faf1, #ecfdf3);
  color: #0f9d6e;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: .05em;
  vertical-align: middle;
}

.dian115-summary-mark {
  background: linear-gradient(145deg, #eef2ff, #f5f7ff);
  color: #5b6ee1;
}

.dian115-mode {
  color: #64748b;
}

.dian115-mode.is-lucky {
  color: #b45309;
}

/* dian115 表单：登录方式 / 签到模式单选胶囊化 */
.dian115-form :deep(.n-radio-group) {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  background: #f8fafc;
  border: 1px solid #eef2f7;
  border-radius: 10px;
}

.dian115-form :deep(.n-radio) {
  padding: 5px 14px;
  border-radius: 8px;
  transition: background-color 0.2s ease, box-shadow 0.2s ease;
}

.dian115-form :deep(.n-radio:hover) {
  background: #ffffff;
}

.dian115-form :deep(.n-radio.n-radio--checked) {
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}

.glados-points.muted {
  color: #a7afbd;
}

.glados-leftdays {
  color: #64748b;
}

.glados-proxy-hint {
  margin-top: -8px;
  color: #94a3b8;
  font-size: var(--text-xs);
  line-height: 1.6;
}

.glados-traffic {
  color: #64748b;
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
}

.glados-subscription-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.glados-subscription-url {
  overflow: hidden;
  color: #64748b;
  font-size: var(--text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.placeholder-cell {
  color: #a7afbd !important;
  font-variant-numeric: tabular-nums;
}

.action-group :deep(.pokemon-renew-btn) {
  --n-color: #4f46e5 !important;
  --n-color-hover: #4338ca !important;
  --n-color-pressed: #3730a3 !important;
  --n-border: 1px solid #4f46e5 !important;
  --n-border-hover: 1px solid #4338ca !important;
  min-width: 62px;
}

.account-kind-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 16px;
  padding: 16px 18px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
}

.account-kind-switch > div {
  display: grid;
  gap: 2px;
}

.account-kind-switch strong {
  color: #0f172a;
  font-size: 14px;
  font-weight: 600;
}

.account-kind-switch span {
  color: #94a3b8;
  font-size: 12px;
}

.account-kind-select {
  width: 180px;
}

@media (max-width: 980px) {
  :global(.console-main-flat:has(.public-checkin-page) .console-content-flat) {
    padding: 24px;
  }

  .panel-toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .toolbar-left,
  .toolbar-right,
  .announcements-toolbar,
  .announcement-card__header,
  .announcement-card__footer {
    flex-wrap: wrap;
  }

  .announcements-toolbar {
    align-items: flex-start;
  }

  .form-grid,
  .log-filters {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 640px) {
  :global(.console-main-flat:has(.public-checkin-page) .console-topbar-flat),
  :global(.console-main-flat:has(.public-checkin-page) .console-content-flat) {
    padding-left: 16px;
    padding-right: 16px;
  }

  .form-grid,
  .log-filters {
    grid-template-columns: 1fr;
  }

  .account-kind-switch {
    align-items: stretch;
    flex-direction: column;
  }

  .account-kind-select {
    width: 100%;
  }

  .modal-footer {
    flex-direction: column;
  }

  .modal-footer-actions {
    justify-content: flex-end;
  }

  .announcement-card {
    padding: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .announcement-cell :deep(.announcement-pill),
  .announcement-card,
  .announcement-skeleton-card {
    transition: none;
    animation: none;
  }

  .announcement-cell :deep(.announcement-pill:not(.n-button--disabled):hover),
  .announcement-card:hover {
    transform: none;
  }
}
</style>
