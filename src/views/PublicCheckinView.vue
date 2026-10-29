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
            <col class="col-site">
            <col class="col-balance">
            <col class="col-switch">
            <col class="col-status">
            <col class="col-announcement">
            <col class="col-actions">
          </colgroup>
          <thead>
            <tr>
              <th>账号</th>
              <th>余额</th>
              <th>自动签到</th>
              <th>状态</th>
              <th>公告</th>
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
              <tr v-if="row.kind === 'pokemon'" class="pokemon-summary-row">
                <td>
                  <div class="pokemon-summary-name">
                    <span class="pokemon-summary-mark">PK</span>
                    <strong>宝可梦套餐</strong>
                  </div>
                </td>
                <td class="placeholder-cell">-</td>
                <td class="placeholder-cell">-</td>
                <td class="placeholder-cell">-</td>
                <td class="placeholder-cell">-</td>
                <td>
                  <div class="account-actions">
                    <n-button class="row-btn pokemon-renew-btn" type="primary" size="small" @click="openPokemonModal">
                      续费
                    </n-button>
                  </div>
                </td>
              </tr>
              <tr v-else-if="row.kind === 'glados'" class="glados-summary-row">
                <td>
                  <div class="account-site-cell">
                    <span class="glados-summary-mark">GL</span>
                    <a
                      class="account-site-link"
                      href="https://glados.cloud"
                      target="_blank"
                      rel="noopener noreferrer"
                      title="https://glados.cloud"
                    >
                      {{ row.account.label }}
                    </a>
                  </div>
                </td>
                <td>
                  <div class="account-balance-cell">
                    <div class="account-balance-cell__points-line">
                      <strong v-if="row.account.points != null" class="glados-points">
                        {{ row.account.points }} 积分
                      </strong>
                      <strong v-else class="glados-points muted">-</strong>
                      <span
                        v-if="row.account.todayRewardPoints != null && row.account.todayRewardPoints > 0"
                        class="account-balance-cell__daily is-reward"
                        title="今日签到获得"
                      >
                        +{{ row.account.todayRewardPoints }}
                      </span>
                    </div>
                    <span class="account-balance-cell__daily glados-leftdays" :title="gladosExpiryTitle(row.account)">
                      {{ gladosLeftDaysText(row.account) }}
                    </span>
                    <span class="glados-traffic" title="本月已用流量 / 套餐额度">
                      {{ gladosTrafficText(row.account) }}
                    </span>
                  </div>
                </td>
                <td>
                  <span
                    class="auto-checkin-badge"
                    :class="row.account.checkinEnabled ? 'is-on' : 'is-off'"
                    title="如需修改自动签到，请进入编辑账号"
                  >
                    {{ row.account.checkinEnabled ? '开启' : '关闭' }}
                  </span>
                </td>
                <td>
                  <div class="account-status-cell">
                    <n-tag :type="healthTagType(gladosHealthState(row.account))" size="small" :bordered="false">
                      {{ gladosHealthLabel(row.account) }}
                    </n-tag>
                    <span
                      :class="row.account.status === 'error' ? 'error-small' : 'muted-small'"
                      :title="gladosHealthMessage(row.account)"
                    >
                      {{ gladosHealthMessage(row.account) }}
                    </span>
                  </div>
                </td>
                <td>
                  <div v-if="row.account.subscriptionUrl" class="glados-subscription-cell">
                    <span class="glados-subscription-url" :title="row.account.subscriptionUrl">
                      {{ row.account.subscriptionUrl }}
                    </span>
                    <button
                      type="button"
                      class="table-icon-button"
                      title="复制订阅链接"
                      aria-label="复制订阅链接"
                      @click="copyGladosSubscription(row.account)"
                    >
                      <CopyGlyph />
                    </button>
                  </div>
                  <span v-else class="placeholder-cell">-</span>
                </td>
                <td>
                  <div class="account-actions">
                    <n-button
                      class="row-btn row-btn-blue"
                      :class="{ 'is-loading-pretty': gladosBusyIs(row.account, 'test') }"
                      size="small"
                      :loading="gladosBusyIs(row.account, 'test')"
                      :disabled="gladosBusyIs(row.account, 'any')"
                      @click="testGladosRow(row.account)"
                    >
                      <span class="row-btn-label">检测</span>
                    </n-button>
                    <n-button
                      class="row-btn row-btn-green"
                      :class="{ 'is-loading-pretty': gladosBusyIs(row.account, 'checkin') }"
                      size="small"
                      :loading="gladosBusyIs(row.account, 'checkin')"
                      :disabled="gladosBusyIs(row.account, 'any')"
                      @click="runGladosAccountCheckin(row.account)"
                    >
                      <span class="row-btn-label">签到</span>
                    </n-button>
                    <n-button
                      class="row-btn row-btn-gray"
                      :class="{ 'is-loading-pretty': gladosBusyIs(row.account, 'balance') }"
                      size="small"
                      :loading="gladosBusyIs(row.account, 'balance')"
                      :disabled="gladosBusyIs(row.account, 'any')"
                      @click="refreshGladosAccountBalance(row.account)"
                    >
                      <span class="row-btn-label">余额</span>
                    </n-button>
                    <n-button class="row-btn row-btn-gray" size="small" @click="openEditGladosModal(row.account)">编辑</n-button>
                    <n-button class="row-btn row-btn-red" size="small" @click="confirmDeleteGlados(row.account)">删除</n-button>
                  </div>
                </td>
              </tr>
              <tr v-else-if="row.kind === 'dian115'" class="glados-summary-row dian115-summary-row">
                <td>
                  <div class="account-site-cell">
                    <span class="glados-summary-mark dian115-summary-mark">D1</span>
                    <a
                      class="account-site-link"
                      href="https://m.dian115.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      title="https://m.dian115.com"
                    >
                      {{ row.account.label }}
                    </a>
                  </div>
                </td>
                <td>
                  <div class="account-balance-cell">
                    <div class="account-balance-cell__points-line">
                      <strong v-if="row.account.points != null" class="glados-points">
                        {{ row.account.points }} 积分
                      </strong>
                      <strong v-else class="glados-points muted">-</strong>
                      <span
                        v-if="row.account.todayRewardPoints != null && row.account.todayRewardPoints > 0"
                        class="account-balance-cell__daily is-reward"
                        title="今日签到获得"
                      >
                        +{{ row.account.todayRewardPoints }}
                      </span>
                    </div>
                    <span class="account-balance-cell__daily dian115-mode" :class="{ 'is-lucky': row.account.checkinMode === 'lucky' }" title="签到模式">
                      {{ row.account.checkinMode === 'lucky' ? '运气签到' : '普通签到' }}
                    </span>
                  </div>
                </td>
                <td>
                  <span
                    class="auto-checkin-badge"
                    :class="row.account.checkinEnabled ? 'is-on' : 'is-off'"
                    title="如需修改自动签到，请进入编辑账号"
                  >
                    {{ row.account.checkinEnabled ? '开启' : '关闭' }}
                  </span>
                </td>
                <td>
                  <div class="account-status-cell">
                    <n-tag :type="healthTagType(dian115HealthState(row.account))" size="small" :bordered="false">
                      {{ dian115HealthLabel(row.account) }}
                    </n-tag>
                    <span
                      :class="row.account.status === 'error' ? 'error-small' : 'muted-small'"
                      :title="dian115HealthMessage(row.account)"
                    >
                      {{ dian115HealthMessage(row.account) }}
                    </span>
                  </div>
                </td>
                <td class="placeholder-cell">-</td>
                <td>
                  <div class="account-actions">
                    <n-button
                      class="row-btn row-btn-blue"
                      :class="{ 'is-loading-pretty': dian115BusyIs(row.account, 'test') }"
                      size="small"
                      :loading="dian115BusyIs(row.account, 'test')"
                      :disabled="dian115BusyIs(row.account, 'any')"
                      @click="testDian115Row(row.account)"
                    >
                      <span class="row-btn-label">检测</span>
                    </n-button>
                    <n-button
                      class="row-btn row-btn-green"
                      :class="{ 'is-loading-pretty': dian115BusyIs(row.account, 'checkin') }"
                      size="small"
                      :loading="dian115BusyIs(row.account, 'checkin')"
                      :disabled="dian115BusyIs(row.account, 'any')"
                      @click="runDian115AccountCheckin(row.account)"
                    >
                      <span class="row-btn-label">签到</span>
                    </n-button>
                    <n-button
                      class="row-btn row-btn-gray"
                      :class="{ 'is-loading-pretty': dian115BusyIs(row.account, 'balance') }"
                      size="small"
                      :loading="dian115BusyIs(row.account, 'balance')"
                      :disabled="dian115BusyIs(row.account, 'any')"
                      @click="refreshDian115AccountBalance(row.account)"
                    >
                      <span class="row-btn-label">余额</span>
                    </n-button>
                    <n-button class="row-btn row-btn-gray" size="small" @click="openEditDian115Modal(row.account)">编辑</n-button>
                    <n-button class="row-btn row-btn-red" size="small" @click="confirmDeleteDian115(row.account)">删除</n-button>
                  </div>
                </td>
              </tr>
              <tr v-else>
                <td>
                  <a
                    class="account-site-link"
                    :href="row.account.site.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    :title="row.account.site.url"
                  >
                    {{ row.account.site.name }}
                  </a>
                </td>
                <td>
                  <div class="account-balance-cell">
                    <strong :title="formatMoney(row.account.balance)">{{ formatCompactMoney(row.account.balance) }}</strong>
                    <span
                      v-if="hasDailyBalanceDisplay(row.account)"
                      class="account-balance-cell__daily"
                      :class="dailyBalanceDisplayClass(row.account)"
                      :title="dailyBalanceDisplayTitle(row.account)"
                    >
                      {{ formatDailyBalanceDisplay(row.account) }}
                    </span>
                  </div>
                </td>
                <td>
                  <span
                    class="auto-checkin-badge"
                    :class="row.account.checkinEnabled ? 'is-on' : 'is-off'"
                    title="如需修改自动签到，请进入编辑账号"
                  >
                    {{ row.account.checkinEnabled ? '开启' : '关闭' }}
                  </span>
                </td>
                <td>
                  <div class="account-status-cell">
                    <n-tag :type="healthTagType(row.account.healthState)" size="small" :bordered="false">
                      {{ healthLabel(row.account.healthState) }}
                    </n-tag>
                    <span :class="row.account.healthState === 'normal' ? 'muted-small' : 'error-small'" :title="row.account.healthMessage || ''">
                      {{ row.account.healthMessage || '-' }}<span v-if="row.account.useProxy"> · 本地代理</span>
                    </span>
                  </div>
                </td>
                <td>
                  <div class="announcement-cell">
                    <n-button
                      class="announcement-pill"
                      :class="{ 'has-unread': row.account.announcementUnreadCount > 0 }"
                      size="small"
                      :disabled="isAccountBusy(row.account.id)"
                      :aria-label="`查看 ${row.account.site.name} 的公告`"
                      @click="openAnnouncementsModal(row.account)"
                    >
                      <span class="announcement-pill__label">公告</span>
                      <span v-if="row.account.announcementUnreadCount > 0" class="announcement-pill__badge">
                        {{ formatAnnouncementUnreadCount(row.account.announcementUnreadCount) }}
                      </span>
                      <span v-else class="announcement-pill__hint">查看</span>
                    </n-button>
                  </div>
                </td>
                <td>
                  <div class="account-actions">
                    <n-button
                      class="row-btn row-btn-blue"
                      :class="{ 'is-loading-pretty': isAccountActionLoading(row.account.id, 'test') }"
                      size="small"
                      :loading="isAccountActionLoading(row.account.id, 'test')"
                      :disabled="isAccountBusy(row.account.id)"
                      @click="testAccount(row.account.id)"
                    >
                      <span class="row-btn-label">检测</span>
                    </n-button>
                    <n-button
                      class="row-btn row-btn-violet"
                      :class="{ 'is-loading-pretty': isAccountActionLoading(row.account.id, 'models') }"
                      size="small"
                      :loading="isAccountActionLoading(row.account.id, 'models')"
                      :disabled="isAccountBusy(row.account.id)"
                      @click="openModelsModal(row.account)"
                    >
                      <span class="row-btn-label">模型</span>
                    </n-button>
                    <n-button
                      class="row-btn row-btn-green"
                      :class="{ 'is-loading-pretty': isAccountActionLoading(row.account.id, 'checkin') }"
                      size="small"
                      :loading="isAccountActionLoading(row.account.id, 'checkin')"
                      :disabled="isAccountBusy(row.account.id)"
                      @click="runAccountCheckin(row.account.id)"
                    >
                      <span class="row-btn-label">签到</span>
                    </n-button>
                    <n-button
                      class="row-btn row-btn-gray"
                      :class="{ 'is-loading-pretty': isAccountActionLoading(row.account.id, 'balance') }"
                      size="small"
                      :loading="isAccountActionLoading(row.account.id, 'balance')"
                      :disabled="isAccountBusy(row.account.id)"
                      @click="refreshAccountBalance(row.account.id)"
                    >
                      <span class="row-btn-label">余额</span>
                    </n-button>
                    <n-button class="row-btn row-btn-gray" size="small" :disabled="isAccountBusy(row.account.id)" @click="openEditModal(row.account)">编辑</n-button>
                    <n-button class="row-btn row-btn-red" size="small" :disabled="isAccountBusy(row.account.id)" @click="confirmDelete(row.account)">删除</n-button>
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
      :title="accountModalTitle"
      :style="{ width: accountKind === 'pokemon' ? 'min(1180px, 96vw)' : 'min(720px, 94vw)', borderRadius: '12px' }"
      content-style="max-height: calc(100vh - 150px); overflow: auto;"
      @after-leave="resetAccountModalContext"
    >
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

      <n-form v-if="accountKind === 'public'" label-placement="top" class="account-form designed-form" autocomplete="off">
        <div class="form-autofill-guard" aria-hidden="true">
          <input type="text" tabindex="-1" autocomplete="username" name="public-checkin-autofill-username" />
          <input type="password" tabindex="-1" autocomplete="new-password" name="public-checkin-autofill-password" />
        </div>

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

        <n-form-item :label="editingAccount ? 'Key（留空则不修改）' : 'Key'">
          <n-input
            v-model:value="accountForm.key"
            type="textarea"
            :autosize="{ minRows: 5, maxRows: 8 }"
            :input-props="accountKeyInputProps"
            placeholder='Cookie: session=...; acw_tc=...
或 access_token
或 {"username":"username","password":"password"}'
          />
          <template #feedback>
            会自动识别 cookie、access_token、username/password，服务端加密保存。
          </template>
        </n-form-item>

        <n-form-item :label="editingAccount ? 'User ID / New-Api-User（修改 Key 时填写）' : 'User ID / New-Api-User'">
          <SecretInput
            v-model:value="accountForm.platformUserId"
            placeholder="可从浏览器 Network 请求头 New-Api-User 中复制"
            :input-props="accountPlatformUserIdInputProps"
          />
        </n-form-item>

        <n-form-item :label="editingAccount ? '模型检测 API Key（留空则不修改）' : '模型检测 API Key'">
          <SecretInput
            v-model:value="accountForm.apiKey"
            placeholder="仅用于模型检测，填写站点的 API Key"
            :input-props="accountApiKeyInputProps"
          />
          <template #feedback>
            该 Key 仅用于“模型”按钮的模型列表和测速，不影响签到、余额和连接检测。
          </template>
        </n-form-item>

        <div class="switch-row">
          <n-checkbox v-model:checked="accountForm.checkinEnabled">启用自动签到</n-checkbox>
          <n-checkbox v-model:checked="accountForm.useProxy">启用本地代理</n-checkbox>
        </div>
      </n-form>

      <n-form v-else-if="accountKind === 'glados'" label-placement="top" class="account-form designed-form glados-form" autocomplete="off">
        <div class="form-autofill-guard" aria-hidden="true">
          <input type="text" tabindex="-1" autocomplete="username" name="glados-autofill-username" />
          <input type="password" tabindex="-1" autocomplete="new-password" name="glados-autofill-password" />
        </div>

        <n-form-item :label="editingGladosAccount ? '账号名称' : '账号名称'">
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
      </n-form>

      <n-form v-else-if="accountKind === 'dian115'" label-placement="top" class="account-form designed-form dian115-form" autocomplete="off">
        <div class="form-autofill-guard" aria-hidden="true">
          <input type="text" tabindex="-1" autocomplete="username" name="dian115-autofill-username" />
          <input type="password" tabindex="-1" autocomplete="new-password" name="dian115-autofill-password" />
        </div>

        <n-form-item label="账号名称">
          <n-input v-model:value="dian115Form.label" placeholder="例如：dian115 主号" />
        </n-form-item>

        <div class="form-grid">
          <n-form-item label="登录方式">
            <n-radio-group v-model:value="dian115Form.credentialType">
              <n-radio value="password">邮箱密码</n-radio>
              <n-radio value="cookie">Cookie</n-radio>
            </n-radio-group>
          </n-form-item>
          <n-form-item label="签到模式">
            <n-radio-group v-model:value="dian115Form.checkinMode">
              <n-radio value="normal">普通签到</n-radio>
              <n-radio value="lucky">运气签到</n-radio>
            </n-radio-group>
          </n-form-item>
        </div>

        <template v-if="dian115Form.credentialType === 'password'">
          <div class="form-grid">
            <n-form-item label="邮箱">
              <n-input
                v-model:value="dian115Form.email"
                placeholder="登录 m.dian115.com 使用的邮箱"
                :input-props="{ autocomplete: 'off', name: 'dian115-email', spellcheck: false }"
              />
            </n-form-item>
            <n-form-item :label="editingDian115Account ? '密码（留空则不修改）' : '密码'">
              <SecretInput
                v-model:value="dian115Form.password"
                placeholder="登录密码，服务端加密保存"
                :input-props="accountDian115PasswordInputProps"
              />
            </n-form-item>
          </div>
        </template>

        <n-form-item v-else :label="editingDian115Account ? 'Cookie（留空则不修改）' : 'Cookie'">
          <SecretInput
            v-model:value="dian115Form.cookie"
            placeholder="从浏览器 m.dian115.com 的 Network → 请求头 → Cookie 复制完整内容"
            :input-props="accountDian115CookieInputProps"
          />
        </n-form-item>

        <div class="switch-row">
          <n-checkbox v-model:checked="dian115Form.checkinEnabled">启用自动签到</n-checkbox>
          <n-checkbox v-model:checked="dian115Form.useProxy">使用系统代理</n-checkbox>
        </div>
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
            @click="accountKind === 'glados' ? testGladosConnection() : accountKind === 'dian115' ? testDian115Connection() : testFormConnection()"
          >
            检测连接
          </n-button>
          <div class="modal-footer-actions">
            <n-button @click="accountModalVisible = false">取消</n-button>
            <n-button
              type="primary"
              :loading="accountSaving"
              @click="accountKind === 'glados' ? submitGladosAccount() : accountKind === 'dian115' ? submitDian115Account() : submitAccount()"
            >
              保存
            </n-button>
          </div>
        </div>
      </template>
    </n-modal>

    <n-modal v-model:show="logModalVisible" preset="card" class="public-checkin-modal log-modal" title="签到日志" style="width: min(920px, 94vw); border-radius: 12px;">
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

    <n-modal v-model:show="settingsModalVisible" preset="card" class="public-checkin-modal settings-modal" title="调度设置" style="width: min(560px, 94vw); max-height: calc(100dvh - 32px); margin: 16px auto; border-radius: 12px;">
      <n-form label-placement="top" class="designed-form settings-form">
        <p class="schedule-note">签到设置从次日生效，当天沿用已生成的计划。首次启用也从次日开始。</p>
        <n-form-item label="执行方式">
          <n-select v-model:value="settingsForm.scheduleMode" :options="[{ label: '每天随机时间', value: 'random' }, { label: '每天固定时间', value: 'fixed' }]" />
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
        <n-form-item label="失败后额外重试次数" :validation-status="settingsErrors.maxRetries ? 'error' : undefined" :feedback="settingsErrors.maxRetries">
          <n-input-number v-model:value="settingsForm.maxRetries" :input-props="{ 'aria-label': '失败后额外重试次数' }" :min="0" :max="3" :precision="0" style="width: 100%;" />
        </n-form-item>
        <div class="schedule-fields">
          <n-form-item label="最短重试间隔（分钟）" :validation-status="settingsErrors.retryMinMinutes ? 'error' : undefined" :feedback="settingsErrors.retryMinMinutes">
            <n-input-number v-model:value="settingsForm.retryMinMinutes" :input-props="{ 'aria-label': '最短重试间隔（分钟）' }" :min="1" :max="1440" :precision="0" style="width: 100%;" />
          </n-form-item>
          <n-form-item label="最长重试间隔（分钟）" :validation-status="settingsErrors.retryMaxMinutes ? 'error' : undefined" :feedback="settingsErrors.retryMaxMinutes">
            <n-input-number v-model:value="settingsForm.retryMaxMinutes" :input-props="{ 'aria-label': '最长重试间隔（分钟）' }" :min="1" :max="1440" :precision="0" style="width: 100%;" />
          </n-form-item>
        </div>
        <p class="schedule-note">整批账号每天随机开始一次；仅失败账号按随机间隔重试，成功即停止，重试不跨天。首次汇总后，有重试时再发送最终汇总。</p>
        <n-form-item label="公告自动检测">
          <n-select v-model:value="settingsForm.announcementPollingIntervalMinutes" :options="announcementPollingOptions" />
          <template #feedback>默认 30 分钟一次，任务串行执行且不可重叠，避免对公益站造成明显压力。</template>
        </n-form-item>
        <n-form-item label="时区">
          <n-select v-model:value="settingsForm.timezone" :options="timezoneOptions" />
        </n-form-item>
        <div class="schedule-status" role="status" aria-live="polite">
          <template v-if="schedulerStatus">
            <strong>今日任务：{{ scheduleStateLabels[schedulerStatus.state] }}</strong>
            <div>当前计划时区：{{ schedulerStatus.timezone }}</div>
            <div>今日计划时间：{{ formatScheduleTime(schedulerStatus.plannedAt) }}</div>
            <div>待重试账号：{{ schedulerStatus.pendingRetries }}</div>
            <div>下次执行时间：{{ formatScheduleTime(schedulerStatus.nextRunAt) }}</div>
            <div v-if="schedulerStatus.activationDate && schedulerStatus.localDate < schedulerStatus.activationDate">首次启用日期：{{ schedulerStatus.activationDate }}</div>
          </template>
          <span v-else>{{ schedulerStatusError || '正在读取今日计划…' }}</span>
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

    <n-modal v-model:show="modelsModalVisible" preset="card" class="public-checkin-modal models-modal" :title="modelsModalTitle" style="width: min(680px, 94vw); border-radius: 12px;">
      <div class="models-modal-body">
        <div class="models-summary">
          <span>共 {{ modelProbeItems.length }} 个模型</span>
          <span v-if="modelsLoading" class="models-summary-loading">正在读取...</span>
          <span v-else-if="isCurrentSiteProbeBlocked" class="models-summary-cooldown">{{ modelsCooldownText }}</span>
        </div>

        <div v-if="modelsLoading && modelProbeItems.length === 0" class="models-loading-list">
          <div v-for="index in 6" :key="index" class="model-skeleton-row"></div>
        </div>

        <div v-else-if="modelProbeItems.length === 0" class="table-empty">
          未读取到可用模型。该站点暂时没有返回模型列表，请确认 API Key 有模型权限，或稍后再试。
        </div>

        <div v-else class="models-list">
          <div
            v-for="item in modelProbeItems"
            :key="item.model"
            class="model-entry"
          >
            <div class="model-row" :class="modelRowClass(item.model)">
              <div class="model-row-main">
                <span class="model-row-indicator"></span>
                <span class="model-row-name">{{ item.model }}</span>
              </div>
              <div class="model-row-actions">
                <span
                  v-if="modelProbeResults[item.model]"
                  class="model-probe-status"
                  :class="modelProbeResults[item.model]?.success ? 'is-success' : 'is-failed'"
                >
                  {{ modelProbeResults[item.model]?.success ? '成功' : '失败' }}
                </span>
                <n-button
                  size="small"
                  secondary
                  type="primary"
                  :loading="isModelProbeLoading(item.model)"
                  :disabled="isAnotherModelProbeRunning(item.model)"
                  @click="runModelProbe(item.model)"
                >
                  {{ modelProbeResults[item.model] ? '重试' : '检测' }}
                </n-button>
              </div>
            </div>

            <div v-if="activeModelProbeName === item.model && activeModelProbePanel" class="model-probe-panel">
              <div class="model-probe-log">
                <div class="model-probe-line">
                  <span class="model-probe-label">开始检测站点：</span>
                  <span class="model-probe-value">{{ activeModelProbePanel.siteName }}</span>
                </div>
                <div class="model-probe-line">
                  <span class="model-probe-label">已选模型：</span>
                  <span class="model-probe-value">{{ activeModelProbePanel.model }}</span>
                </div>
                <div class="model-probe-line">
                  <span class="model-probe-label">发送测试消息：</span>
                  <span class="model-probe-value">"{{ activeModelProbePanel.prompt }}"</span>
                </div>
                <div v-if="activeModelProbeLoading" class="model-probe-line is-muted">
                  正在等待模型响应...
                </div>
                <template v-else>
                  <div class="model-probe-line">
                    <span class="model-probe-label">{{ activeModelProbePanel.success ? '响应：' : '失败：' }}</span>
                  </div>
                  <pre class="model-probe-response">{{ activeModelProbePanel.success ? activeModelProbePanel.responseText : activeModelProbePanel.errorMessage }}</pre>
                  <div class="model-probe-divider"></div>
                  <div class="model-probe-footer" :class="activeModelProbePanel.success ? 'is-success' : 'is-failed'">
                    <span>{{ activeModelProbePanel.success ? '检测完成' : '检测失败' }}</span>
                    <span>{{ activeModelProbePanel.latencyMs }} ms</span>
                  </div>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>
      <template #footer>
        <div class="modal-footer">
          <div class="modal-footer-actions">
            <n-button @click="closeModelsModal">关闭</n-button>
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
  NTag,
  NTimePicker,
  createDiscreteApi,
  type DataTableColumns
} from 'naive-ui';
import SecretInput from '../components/SecretInput.vue';
import { CopyGlyph } from '../components/icons';
import PokemonRenewalView from './PokemonRenewalView.vue';
import { PublicCheckinProbeRateLimitError, api } from '../api';
import { usePublicCheckinConsole } from '../state/public-checkin-console';
import { renderPublicCheckinAnnouncementContent } from '../utils/public-checkin-announcements';
import { copyToClipboard } from '../utils/clipboard';
import type {
  PublicCheckinAccount,
  PublicCheckinAnnouncement,
  PublicCheckinLog,
  PublicCheckinModelProbeItem,
  PublicCheckinProbeRateLimit,
  PublicCheckinSingleModelProbeResponse,
  PublicCheckinStatus,
  PublicCheckinSettings,
  PokemonRenewalAccount,
  GladosCheckinAccount,
  GladosCheckinLogResponse,
  GladosExchangePlan,
  Dian115CheckinAccount,
  Dian115CheckinLogResponse,
  Dian115CheckinMode,
  Dian115CredentialType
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
  testAccountModels,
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
const modelsModalVisible = ref(false);
const connectionTesting = ref(false);
const editingAccount = ref<PublicCheckinAccount | null>(null);
const editingGladosAccount = ref<GladosCheckinAccount | null>(null);
const editingDian115Account = ref<Dian115CheckinAccount | null>(null);
const announcementModalAccount = ref<PublicCheckinAccount | null>(null);
const announcements = ref<PublicCheckinAnnouncement[]>([]);
const announcementsLoading = ref(false);
const announcementsSyncing = ref(false);
const announcementError = ref('');
const modelsLoading = ref(false);
const modelsModalSiteName = ref('');
const modelProbeItems = ref<PublicCheckinModelProbeItem[]>([]);
const modelsModalAccountId = ref<number | null>(null);
const modelsModalSiteId = ref<number | null>(null);
const activeModelProbeName = ref('');
const activeModelProbeLoading = ref(false);
const activeModelProbePanel = ref<PublicCheckinSingleModelProbeResponse | null>(null);
const modelProbeResults = ref<Record<string, PublicCheckinSingleModelProbeResponse>>({});
const siteProbeRateLimits = ref<Record<number, PublicCheckinProbeRateLimit>>({});
const currentProbeCooldownSeconds = ref(0);
const expandedAnnouncementIds = ref<Set<number>>(new Set());
const accountPage = ref(1);
const accountPageSize = 12;
const logPage = ref(1);
const logPageSize = 10;
const announcementCache = new Map<number, PublicCheckinAnnouncement[]>();
let announcementSessionId = 0;
let announcementSyncedSessionId: number | null = null;
let modelProbeCooldownTimer: ReturnType<typeof setInterval> | null = null;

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
};

const accountApiKeyInputProps = {
  autocomplete: 'new-password',
  name: 'public-checkin-model-api-key',
  spellcheck: false
};

const accountForm = reactive({
  siteName: '',
  siteUrl: '',
  key: '',
  apiKey: '',
  platformUserId: '',
  checkinEnabled: true,
  useProxy: true
});

const accountGladosCookieInputProps = {
  autocomplete: 'new-password',
  name: 'glados-checkin-cookie',
  spellcheck: false
};

const accountDian115CookieInputProps = {
  autocomplete: 'new-password',
  name: 'dian115-checkin-cookie',
  spellcheck: false
};

const accountDian115PasswordInputProps = {
  autocomplete: 'new-password',
  name: 'dian115-checkin-password',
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
  label: '',
  credentialType: 'password' as Dian115CredentialType,
  cookie: '',
  email: '',
  password: '',
  checkinMode: 'normal' as Dian115CheckinMode,
  checkinEnabled: true,
  useProxy: false
});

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
const modelsModalTitle = computed(() => modelsModalSiteName.value ? `模型管理 · ${modelsModalSiteName.value}` : '模型管理');
const activeSiteProbeRateLimit = computed(() => {
  const siteId = modelsModalSiteId.value;
  if (!siteId) return null;
  return siteProbeRateLimits.value[siteId] || null;
});
const isCurrentSiteProbeBlocked = computed(() => Boolean(activeSiteProbeRateLimit.value?.blocked && currentProbeCooldownSeconds.value > 0));
const modelsCooldownText = computed(() => {
  if (!isCurrentSiteProbeBlocked.value) return '';
  return `${currentProbeCooldownSeconds.value} 秒后可再试`;
});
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

function resetModelsModalState(): void {
  modelsLoading.value = false;
  modelsModalAccountId.value = null;
  modelsModalSiteId.value = null;
  modelsModalSiteName.value = '';
  modelProbeItems.value = [];
  activeModelProbeName.value = '';
  activeModelProbeLoading.value = false;
  activeModelProbePanel.value = null;
  modelProbeResults.value = {};
  currentProbeCooldownSeconds.value = 0;
  stopProbeCooldownTimer();
}

function isModelProbeLoading(model: string): boolean {
  return activeModelProbeLoading.value && activeModelProbeName.value === model;
}

function isAnotherModelProbeRunning(model: string): boolean {
  return isCurrentSiteProbeBlocked.value || (activeModelProbeLoading.value && activeModelProbeName.value !== model);
}

function modelRowClass(model: string): string {
  const result = modelProbeResults.value[model];
  if (!result) return 'is-idle';
  return result.success ? 'is-success' : 'is-failed';
}

function toProbeRateLimit(input?: Partial<PublicCheckinProbeRateLimit> | null): PublicCheckinProbeRateLimit {
  return {
    windowSeconds: 60,
    warningThreshold: 4,
    blockedThreshold: 5,
    usedCount: Number(input?.usedCount || 0),
    remainingCount: Math.max(0, Number(input?.remainingCount ?? 4)),
    retryAfterSeconds: Math.max(0, Number(input?.retryAfterSeconds || 0)),
    shouldWarn: input?.shouldWarn === true,
    blocked: input?.blocked === true
  };
}

function stopProbeCooldownTimer(): void {
  if (modelProbeCooldownTimer) {
    clearInterval(modelProbeCooldownTimer);
    modelProbeCooldownTimer = null;
  }
}

function syncProbeCooldownClock(): void {
  const rateLimit = activeSiteProbeRateLimit.value;
  if (!rateLimit?.blocked || rateLimit.retryAfterSeconds <= 0) {
    currentProbeCooldownSeconds.value = 0;
    stopProbeCooldownTimer();
    return;
  }

  currentProbeCooldownSeconds.value = rateLimit.retryAfterSeconds;
  if (modelProbeCooldownTimer) {
    return;
  }

  modelProbeCooldownTimer = setInterval(() => {
    if (currentProbeCooldownSeconds.value <= 1) {
      currentProbeCooldownSeconds.value = 0;
      const siteId = modelsModalSiteId.value;
      if (siteId && siteProbeRateLimits.value[siteId]) {
        siteProbeRateLimits.value = {
          ...siteProbeRateLimits.value,
          [siteId]: {
            ...siteProbeRateLimits.value[siteId],
            blocked: false,
            shouldWarn: false,
            retryAfterSeconds: 0,
            remainingCount: 4
          }
        };
      }
      stopProbeCooldownTimer();
      return;
    }
    currentProbeCooldownSeconds.value -= 1;
  }, 1000);
}

function applySiteProbeRateLimit(siteId: number | null, input?: Partial<PublicCheckinProbeRateLimit> | null): void {
  if (!siteId || !input) {
    syncProbeCooldownClock();
    return;
  }
  siteProbeRateLimits.value = {
    ...siteProbeRateLimits.value,
    [siteId]: toProbeRateLimit(input)
  };
  syncProbeCooldownClock();
}

function resetAccountForm(): void {
  accountForm.siteName = '';
  accountForm.siteUrl = '';
  accountForm.key = '';
  accountForm.apiKey = '';
  accountForm.platformUserId = '';
  accountForm.checkinEnabled = true;
  accountForm.useProxy = true;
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
  dian115Form.label = '';
  dian115Form.credentialType = 'password';
  dian115Form.cookie = '';
  dian115Form.email = '';
  dian115Form.password = '';
  dian115Form.checkinMode = 'normal';
  dian115Form.checkinEnabled = true;
  dian115Form.useProxy = false;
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
  if (!dian115Form.label.trim()) {
    message.warning('请输入账号名称');
    return;
  }
  if (dian115Form.credentialType === 'password') {
    if (!dian115Form.email.trim()) {
      message.warning('请输入登录邮箱');
      return;
    }
    if (!editingDian115Account.value && !dian115Form.password) {
      message.warning('请输入登录密码');
      return;
    }
  } else if (!editingDian115Account.value && !dian115Form.cookie.trim()) {
    message.warning('请输入 dian115 Cookie');
    return;
  }
  try {
    if (editingDian115Account.value) {
      const payload: Parameters<typeof api.updateDian115CheckinAccount>[1] = {
        label: dian115Form.label.trim(),
        credentialType: dian115Form.credentialType,
        checkinMode: dian115Form.checkinMode,
        checkinEnabled: dian115Form.checkinEnabled,
        useProxy: dian115Form.useProxy
      };
      if (dian115Form.credentialType === 'password') {
        payload.email = dian115Form.email.trim();
        if (dian115Form.password) payload.password = dian115Form.password;
      } else if (dian115Form.cookie.trim()) {
        payload.cookie = dian115Form.cookie.trim();
      }
      await api.updateDian115CheckinAccount(editingDian115Account.value.id, payload);
    } else {
      await api.createDian115CheckinAccount({
        label: dian115Form.label.trim(),
        credentialType: dian115Form.credentialType,
        cookie: dian115Form.credentialType === 'cookie' ? dian115Form.cookie.trim() : undefined,
        email: dian115Form.credentialType === 'password' ? dian115Form.email.trim() : undefined,
        password: dian115Form.credentialType === 'password' ? dian115Form.password : undefined,
        checkinMode: dian115Form.checkinMode,
        checkinEnabled: dian115Form.checkinEnabled,
        useProxy: dian115Form.useProxy
      });
    }
    accountModalVisible.value = false;
    await reloadDian115Accounts();
  } catch (error) {
    message.error(error instanceof Error ? error.message : '保存失败');
  }
}

/** 添加弹框里的「检测连接」：无需保存，用填写的信息直接验证（只读，不触发签到）。 */
async function testDian115Connection(): Promise<void> {
  if (dian115Form.credentialType === 'password') {
    if (!dian115Form.email.trim() || !dian115Form.password) {
      message.warning('请先填写邮箱和密码，再进行检测');
      return;
    }
  } else if (!dian115Form.cookie.trim()) {
    message.warning('请先填写 Cookie，再进行检测');
    return;
  }
  connectionTesting.value = true;
  try {
    const result = await api.testDian115Cookie({
      credentialType: dian115Form.credentialType,
      cookie: dian115Form.credentialType === 'cookie' ? dian115Form.cookie.trim() : undefined,
      email: dian115Form.credentialType === 'password' ? dian115Form.email.trim() : undefined,
      password: dian115Form.credentialType === 'password' ? dian115Form.password : undefined,
      useProxy: dian115Form.useProxy
    });
    if (result.success) {
      const who = result.nickname || result.email || '未知用户';
      const points = result.points != null ? `${result.points} 积分` : '积分未知';
      message.success(`连接正常 · ${who} · ${points}`);
    } else {
      message.error(result.message || '连接失败');
    }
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
  dian115Form.label = row.label;
  dian115Form.credentialType = row.credentialType;
  dian115Form.cookie = '';
  dian115Form.email = row.email || '';
  dian115Form.password = '';
  dian115Form.checkinMode = row.checkinMode;
  dian115Form.checkinEnabled = row.checkinEnabled;
  dian115Form.useProxy = row.useProxy;
  accountModalVisible.value = true;
  if (row.credentialType === 'cookie') {
    try {
      const credential = await api.getDian115CheckinCredential(row.id);
      dian115Form.cookie = credential.cookie;
    } catch (error) {
      handleApiError(error);
    }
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
      await api.runDian115Checkin(row.id);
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
  accountForm.key = '';
  accountForm.apiKey = '';
  accountForm.platformUserId = '';
  accountModalVisible.value = true;
  try {
    const credential = await api.getPublicCheckinCredential(row.id);
    if (credential.credential.type === 'cookie') accountForm.key = credential.credential.cookie || '';
    if (credential.credential.type === 'access_token') accountForm.key = credential.credential.accessToken || '';
    if (credential.credential.type === 'password') {
      accountForm.key = JSON.stringify({
        username: credential.credential.username || '',
        password: credential.credential.password || ''
      });
    }
    accountForm.apiKey = credential.apiKey || '';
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
      currentCredentialType: editingAccount.value?.credentialType
    });
    const ok = await saveAccount(payload, editingAccount.value?.id);
    if (ok) accountModalVisible.value = false;
  } catch (error) {
    message.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function openModelsModal(account: PublicCheckinAccount): Promise<void> {
  if (!account.hasApiKey) {
    message.warning(`请先在“${account.site.name}”账号的编辑弹窗里配置 API Key`);
    return;
  }

  resetModelsModalState();
  const requestedAccountId = account.id;
  modelsModalAccountId.value = account.id;
  modelsModalSiteId.value = account.siteId;
  modelsModalSiteName.value = account.site.name;
  modelsModalVisible.value = true;
  modelsLoading.value = true;

  try {
    const result = await testAccountModels(account.id);
    if (modelsModalAccountId.value !== requestedAccountId || !modelsModalVisible.value) {
      return;
    }
    modelsModalSiteName.value = result.siteName;
    modelProbeItems.value = result.items;
    applySiteProbeRateLimit(account.siteId, toProbeRateLimit(result.probeRateLimit));
  } catch (error) {
    if (modelsModalAccountId.value === requestedAccountId) {
      modelsModalVisible.value = false;
    }
    handleApiError(error);
  } finally {
    if (modelsModalAccountId.value === requestedAccountId || !modelsModalVisible.value) {
      modelsLoading.value = false;
    }
  }
}

async function runModelProbe(model: string): Promise<void> {
  if (!modelsModalAccountId.value || activeModelProbeLoading.value || isCurrentSiteProbeBlocked.value) {
    return;
  }

  const currentAccountId = modelsModalAccountId.value;
  const currentSiteId = modelsModalSiteId.value;
  activeModelProbeName.value = model;
  activeModelProbeLoading.value = true;
  activeModelProbePanel.value = {
    accountId: currentAccountId,
    siteName: modelsModalSiteName.value,
    model,
    success: false,
    prompt: '你会什么？',
    responseText: null,
    errorMessage: '',
    latencyMs: 0,
    checkedAt: 0,
    probeRateLimit: activeSiteProbeRateLimit.value || toProbeRateLimit()
  };

  try {
    const result = await api.probePublicCheckinModel(currentAccountId, { model });
    if (modelsModalAccountId.value !== currentAccountId || activeModelProbeName.value !== model || !modelsModalVisible.value) {
      return;
    }
    const normalizedResult: PublicCheckinSingleModelProbeResponse = {
      ...result,
      probeRateLimit: toProbeRateLimit(result.probeRateLimit)
    };
    applySiteProbeRateLimit(currentSiteId, normalizedResult.probeRateLimit);
    modelProbeResults.value = {
      ...modelProbeResults.value,
      [model]: normalizedResult
    };
    activeModelProbePanel.value = normalizedResult;
    if (normalizedResult.probeRateLimit.shouldWarn) {
      message.warning(`同一站点 1 分钟内已达到第 4 次检测，${normalizedResult.probeRateLimit.retryAfterSeconds} 秒后可再试`);
    }
  } catch (error) {
    if (modelsModalAccountId.value !== currentAccountId || activeModelProbeName.value !== model || !modelsModalVisible.value) {
      return;
    }
    if (error instanceof PublicCheckinProbeRateLimitError) {
      applySiteProbeRateLimit(currentSiteId, error.probeRateLimit);
      message.error(error.message);
      return;
    }
    const failureResult: PublicCheckinSingleModelProbeResponse = {
      accountId: currentAccountId,
      siteName: modelsModalSiteName.value,
      model,
      success: false,
      prompt: '你会什么？',
      responseText: null,
      errorMessage: toErrorMessage(error, '检测失败'),
      latencyMs: 0,
      checkedAt: Math.floor(Date.now() / 1000),
      probeRateLimit: activeSiteProbeRateLimit.value || toProbeRateLimit()
    };
    modelProbeResults.value = {
      ...modelProbeResults.value,
      [model]: failureResult
    };
    activeModelProbePanel.value = failureResult;
  } finally {
    if (activeModelProbeName.value === model) {
      activeModelProbeLoading.value = false;
    }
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
    (result.success ? message.success : message.error)(
      result.success ? `连接成功，余额：${formatMoney(result.balance)}` : `连接失败：${result.errorMessage || '未知原因'}`
    );
  } catch (error) {
    message.error(error instanceof Error ? error.message : '检测失败');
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

function closeModelsModal(): void {
  modelsModalVisible.value = false;
  resetModelsModalState();
}

watch(modelsModalVisible, (visible) => {
  if (!visible) {
    resetModelsModalState();
  }
});

watch(activeSiteProbeRateLimit, () => {
  syncProbeCooldownClock();
});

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
  stopProbeCooldownTimer();
});
</script>

<style scoped>
:global(.settings-modal .n-card-content) {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-top: 16px;
}
:global(.settings-modal .n-card-header),
:global(.settings-modal .n-card__footer) {
  flex-shrink: 0;
}
.settings-form :deep(.n-form-item-feedback--error) {
  color: var(--n-feedback-text-color-error, #d03050);
}

.schedule-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.schedule-note {
  margin: 0 0 16px;
  color: var(--n-text-color, #475569);
  line-height: 1.6;
}
.schedule-status {
  padding: 12px 16px;
  border: 1px solid var(--n-border-color, #e2e8f0);
  border-radius: 8px;
  line-height: 1.8;
}
@media (max-width: 480px) {
  .schedule-fields { grid-template-columns: minmax(0, 1fr); gap: 0; }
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
  --n-color: #10b981 !important;
  --n-color-hover: #059669 !important;
  --n-color-pressed: #047857 !important;
  --n-color-focus: #059669 !important;
  --n-border: 1px solid #10b981 !important;
  --n-border-hover: 1px solid #059669 !important;
  --n-border-pressed: 1px solid #047857 !important;
  --n-border-focus: 1px solid #059669 !important;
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
  min-width: 1240px;
  table-layout: fixed;
  border-collapse: collapse;
  text-align: left;
}

.accounts-table thead tr {
  border-bottom: 1px solid #e5e7eb;
  background: rgba(249, 250, 251, 0.5);
}

.accounts-table th {
  padding: 12px 24px;
  color: #64748b;
  font-size: var(--text-xs);
  font-weight: var(--weight-bold);
  line-height: 20px;
  letter-spacing: 0;
  text-transform: uppercase;
  white-space: nowrap;
}

.accounts-table .col-site {
  width: 168px;
}

.accounts-table .col-balance {
  width: 132px;
}

.accounts-table .col-switch {
  width: 126px;
}

.accounts-table .col-status {
  width: 168px;
}

/* 该列公益站行放公告按钮，GLaDOS 行放订阅链接，需要容纳截断后的地址与复制按钮。 */
.accounts-table .col-announcement {
  width: 200px;
}

.accounts-table .col-actions {
  width: 384px;
}

.accounts-table th:last-child {
  text-align: left;
}

.accounts-table tbody tr {
  border-bottom: 1px solid #f3f4f6;
  transition: background-color 0.2s ease;
}

.accounts-table tbody tr:hover {
  background: rgba(249, 250, 251, 0.5);
}

.accounts-table td {
  padding: 16px 24px;
  color: #0f172a;
  font-size: var(--text-sm);
  line-height: var(--leading-body);
  vertical-align: middle;
}

.accounts-table th:nth-child(5),
.accounts-table td:nth-child(5) {
  padding-left: 4px;
  padding-right: 8px;
}

.accounts-table th:nth-child(4),
.accounts-table td:nth-child(4) {
  padding-right: 8px;
}

.accounts-table td:last-child {
  text-align: left;
}

.table-empty {
  display: flex;
  min-height: 82px;
  align-items: center;
  justify-content: center;
  color: #94a3b8;
  font-size: var(--text-sm);
}

.account-site-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.account-site-cell .account-site-link {
  min-width: 0;
}

.account-site-cell .glados-summary-mark {
  flex-shrink: 0;
  margin-left: 0;
}

.account-site-link {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  color: #0f172a;
  font-size: var(--text-sm);
  font-weight: var(--weight-bold);
  text-overflow: ellipsis;
  text-decoration: none;
  white-space: nowrap;
  transition: color 0.2s ease;
}

.account-site-link:hover,
.account-site-link:focus-visible {
  color: #4f46e5;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.account-site-link:focus-visible {
  border-radius: 4px;
  outline: 2px solid rgba(79, 70, 229, 0.28);
  outline-offset: 2px;
}

.account-balance-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-width: 100%;
  min-width: 0;
}

.account-balance-cell strong {
  display: block;
  max-width: 100%;
  overflow: hidden;
  color: #374151;
  font-family: var(--font-number);
  font-size: var(--text-lg);
  font-weight: var(--weight-heavy);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1, 'lnum' 1;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-balance-cell__points-line {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 6px;
}

.account-balance-cell__daily {
  color: #9ca3af;
  font-size: var(--text-xs);
  font-weight: var(--weight-semibold);
  line-height: 16px;
}

.account-balance-cell__daily.is-reward {
  color: #16a34a;
}

.account-balance-cell__daily.is-usage {
  color: #dc2626;
}

.auto-checkin-badge {
  display: inline-flex;
  min-width: 52px;
  height: 26px;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  font-size: var(--text-xs);
  font-weight: var(--weight-bold);
  line-height: 1;
}

.auto-checkin-badge.is-on {
  background: #dcfce7;
  color: #15803d;
}

.auto-checkin-badge.is-off {
  background: #f1f5f9;
  color: #64748b;
}

.account-status-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.announcement-cell {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  transform: translateX(-20px);
}

.announcement-cell :deep(.announcement-pill) {
  min-width: 84px;
  height: 36px;
  padding: 0 10px !important;
  border-radius: 999px;
  --n-color: rgba(238, 242, 255, 0.96) !important;
  --n-color-hover: #e0e7ff !important;
  --n-color-pressed: #c7d2fe !important;
  --n-color-focus: #e0e7ff !important;
  --n-text-color: #3730a3 !important;
  --n-text-color-hover: #312e81 !important;
  --n-border: 1px solid rgba(99, 102, 241, 0.2) !important;
  --n-border-hover: 1px solid rgba(99, 102, 241, 0.28) !important;
  --n-border-pressed: 1px solid rgba(99, 102, 241, 0.32) !important;
  --n-border-focus: 1px solid rgba(99, 102, 241, 0.32) !important;
  box-shadow: 0 8px 18px rgba(79, 70, 229, 0.08);
  backdrop-filter: blur(12px);
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}

.announcement-cell :deep(.announcement-pill .n-button__content) {
  gap: 6px;
}

.announcement-cell :deep(.announcement-pill:not(.n-button--disabled):hover) {
  transform: translateY(-1px);
  box-shadow: 0 12px 24px rgba(79, 70, 229, 0.12);
}

.announcement-cell :deep(.announcement-pill.has-unread) {
  --n-color: rgba(255, 247, 237, 0.96) !important;
  --n-color-hover: #ffedd5 !important;
  --n-color-pressed: #fed7aa !important;
  --n-color-focus: #ffedd5 !important;
  --n-text-color: #9a3412 !important;
  --n-text-color-hover: #7c2d12 !important;
  --n-border: 1px solid rgba(249, 115, 22, 0.22) !important;
  --n-border-hover: 1px solid rgba(249, 115, 22, 0.32) !important;
  --n-border-pressed: 1px solid rgba(249, 115, 22, 0.38) !important;
  --n-border-focus: 1px solid rgba(249, 115, 22, 0.38) !important;
  box-shadow: 0 12px 24px rgba(249, 115, 22, 0.12);
}

.announcement-pill__label {
  font-size: var(--text-sm);
  font-weight: var(--weight-bold);
  letter-spacing: 0.01em;
}

.announcement-pill__hint {
  color: inherit;
  font-size: var(--text-xs);
  font-weight: var(--weight-semibold);
  opacity: 0.78;
}

.announcement-pill__badge {
  display: inline-flex;
  min-width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
  padding: 0 6px;
  border-radius: 999px;
  background: linear-gradient(135deg, #fb923c, #f97316);
  color: #ffffff;
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 8px 16px rgba(249, 115, 22, 0.24);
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

.account-actions {
  display: inline-flex;
  flex-wrap: nowrap;
  justify-content: flex-start;
  gap: 6px;
  white-space: nowrap;
}

.account-actions :deep(.row-btn) {
  position: relative;
  height: 32px;
  min-width: 48px;
  padding: 0 8px !important;
  border: 0 !important;
  border-radius: 6px;
  box-shadow: none !important;
  font-size: var(--text-sm);
  font-weight: var(--weight-semibold);
  transition: background-color 0.22s ease, color 0.22s ease, transform 0.18s ease, box-shadow 0.22s ease;
}

.account-actions :deep(.row-btn:not(.n-button--disabled):hover) {
  transform: translateY(-1px);
}

.account-actions :deep(.row-btn:not(.n-button--disabled):focus-visible) {
  outline: 2px solid rgba(79, 70, 229, 0.18);
  outline-offset: 2px;
}

.account-actions :deep(.row-btn .n-button__content) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.account-actions :deep(.row-btn .row-btn-label) {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.account-actions :deep(.row-btn.is-loading-pretty .row-btn-label) {
  opacity: 0;
  transform: translateY(3px);
}

/* 让 loading 图标层铺满整个按钮，绕开 naive-ui 给图标槽写死的 18px 尺寸 */
.account-actions :deep(.row-btn.is-loading-pretty .n-button__icon) {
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
.account-actions :deep(.row-btn.is-loading-pretty .n-button__icon .n-icon-slot) {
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

.account-actions :deep(.row-btn.is-loading-pretty .n-base-loading),
.account-actions :deep(.row-btn.is-loading-pretty .n-base-loading__transition-wrapper),
.account-actions :deep(.row-btn.is-loading-pretty .n-base-loading__container) {
  width: 14px;
  height: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.account-actions :deep(.row-btn.is-loading-pretty .n-base-loading__icon) {
  width: 14px;
  height: 14px;
}

.account-actions :deep(.row-btn.n-button--disabled) {
  opacity: 0.7;
}

.account-actions :deep(.row-btn-blue) {
  background: #eef2ff !important;
  color: #4f46e5 !important;
}

.account-actions :deep(.row-btn-blue:hover) {
  background: #e0e7ff !important;
  color: #3730a3 !important;
  box-shadow: 0 8px 18px rgba(79, 70, 229, 0.12);
}

.account-actions :deep(.row-btn-green) {
  background: #10b981 !important;
  color: #ffffff !important;
}

.account-actions :deep(.row-btn-green:hover) {
  background: #059669 !important;
  box-shadow: 0 8px 18px rgba(16, 185, 129, 0.16);
}

.account-actions :deep(.row-btn-violet) {
  background: #f3e8ff !important;
  color: #7c3aed !important;
}

.account-actions :deep(.row-btn-violet:hover) {
  background: #ede9fe !important;
  color: #6d28d9 !important;
  box-shadow: 0 8px 18px rgba(124, 58, 237, 0.14);
}

.account-actions :deep(.row-btn-gray) {
  background: #f3f4f6 !important;
  color: #4b5563 !important;
}

.account-actions :deep(.row-btn-gray:hover) {
  background: #e5e7eb !important;
  color: #111827 !important;
  box-shadow: 0 8px 18px rgba(148, 163, 184, 0.12);
}

.account-actions :deep(.row-btn-red) {
  background: #fef2f2 !important;
  color: #ef4444 !important;
}

.account-actions :deep(.row-btn-red:hover) {
  background: #fee2e2 !important;
  color: #b91c1c !important;
  box-shadow: 0 8px 18px rgba(239, 68, 68, 0.12);
}

@media (prefers-reduced-motion: reduce) {
  .account-actions :deep(.row-btn),
  .account-actions :deep(.row-btn .row-btn-label) {
    transition: none;
    animation: none;
  }

  .account-actions :deep(.row-btn.is-loading-pretty .row-btn-label) {
    opacity: 0;
    transform: none;
  }

  .account-actions :deep(.row-btn:not(.n-button--disabled):hover) {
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

.models-modal-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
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
  animation: models-skeleton-shimmer 1.2s linear infinite;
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

.models-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: #64748b;
  font-size: var(--text-sm);
  font-weight: var(--weight-semibold);
}

.models-summary-loading {
  color: #7c3aed;
}

.models-summary-cooldown {
  color: #b45309;
}

.models-loading-list,
.models-list {
  display: flex;
  max-height: min(56vh, 520px);
  flex-direction: column;
  gap: 10px;
  overflow: auto;
}

.model-skeleton-row {
  height: 50px;
  border-radius: 10px;
  background:
    linear-gradient(90deg, rgba(226, 232, 240, 0.7) 25%, rgba(241, 245, 249, 0.96) 50%, rgba(226, 232, 240, 0.7) 75%);
  background-size: 200% 100%;
  animation: models-skeleton-shimmer 1.2s linear infinite;
}

.model-entry {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.model-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #ffffff;
  padding: 14px 16px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.18s ease;
}

.model-row:hover {
  transform: translateY(-1px);
}

.model-row.is-success {
  border-color: #dcfce7;
  box-shadow: 0 10px 18px rgba(16, 185, 129, 0.08);
}

.model-row.is-failed {
  border-color: #fecaca;
  box-shadow: 0 10px 18px rgba(239, 68, 68, 0.08);
}

.model-row-main {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
}

.model-row-indicator {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: currentColor;
  flex-shrink: 0;
}

.model-row.is-success .model-row-indicator {
  color: #10b981;
}

.model-row.is-failed .model-row-indicator {
  color: #ef4444;
}

.model-row.is-idle .model-row-indicator {
  color: #94a3b8;
}

.model-row-name {
  overflow: hidden;
  color: #0f172a;
  font-family: var(--font-number);
  font-size: 15px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-row-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.model-probe-status {
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 700;
}

.model-probe-status.is-success {
  background: #dcfce7;
  color: #166534;
}

.model-probe-status.is-failed {
  background: #fee2e2;
  color: #b91c1c;
}

.model-probe-panel {
  border-radius: 14px;
  background: #101828;
  padding: 16px;
  box-shadow: inset 0 0 0 1px rgba(148, 163, 184, 0.12);
}

.model-probe-log {
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: #dbeafe;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
}

.model-probe-line {
  color: #cbd5e1;
}

.model-probe-line.is-muted {
  color: #94a3b8;
}

.model-probe-label {
  color: #93c5fd;
}

.model-probe-value {
  color: #f8fafc;
}

.model-probe-response {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  color: #86efac;
}

.model-probe-divider {
  border-top: 1px solid rgba(148, 163, 184, 0.18);
  margin-top: 4px;
  padding-top: 4px;
}

.model-probe-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-weight: 700;
}

.model-probe-footer.is-success {
  color: #4ade80;
}

.model-probe-footer.is-failed {
  color: #fca5a5;
}

@keyframes models-skeleton-shimmer {
  0% {
    background-position: 200% 0;
  }

  100% {
    background-position: -200% 0;
  }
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

.designed-form :deep(.n-form-item) {
  --n-label-height: 22px;
  --n-feedback-height: 18px;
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
  --n-height: 34px !important;
  --n-border-radius: 6px !important;
}

.log-table :deep(.n-data-table-th) {
  padding: 10px 14px !important;
  background: rgba(249, 250, 251, 0.5);
  color: #64748b;
  font-size: var(--text-xs);
  font-weight: var(--weight-bold);
}

.log-table :deep(.n-data-table-td) {
  padding: 11px 14px !important;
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

.account-actions :deep(.pokemon-renew-btn) {
  --n-color: #6f55d9 !important;
  --n-color-hover: #6046ce !important;
  --n-color-pressed: #553db9 !important;
  --n-border: 1px solid #6f55d9 !important;
  --n-border-hover: 1px solid #6046ce !important;
  min-width: 62px;
}

.account-kind-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 18px;
  padding: 12px 14px;
  border: 1px solid #e4e8f1;
  border-radius: 10px;
  background: #f8f9fc;
}

.account-kind-switch > div {
  display: grid;
  gap: 2px;
}

.account-kind-switch strong {
  color: #20283b;
  font-size: 13px;
}

.account-kind-switch span {
  color: #7b8496;
  font-size: 11px;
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
