// Copyright 2026 The OpenSandbox Authors
// 
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
// 
//     http://www.apache.org/licenses/LICENSE-2.0
// 
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { Alert, Button, Form, Input, Modal, Select, Space, Table, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { AdminTenantSelect } from '../components/AdminTenantSelect';
import { SandboxStateTag } from '../components/SemanticTags';
import { ApiError, adminApi, sandboxApi, snapshotApi } from '../api/client';
import type { Sandbox, Snapshot } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { formatDateTime, sandboxDisplayName } from '../utils/format';

export function SnapshotsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Snapshot[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [tenantErrors, setTenantErrors] = useState<
    { tenant: string; code: string; message: string }[]
  >([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const tenantFilter =
    user?.role === 'admin' ? searchParams.get('tenant') || ALL_TENANTS : undefined;
  const selectedTenant = tenantFilter && tenantFilter !== ALL_TENANTS ? tenantFilter : undefined;
  const [sandboxOptions, setSandboxOptions] = useState<{ label: string; value: string }[]>([]);
  const [sandboxesLoading, setSandboxesLoading] = useState(false);

  const load = async () => {
    if (user?.role === 'admin') {
      setLoading(true);
      setUnavailable(false);
      try {
        const data = await adminApi.listSnapshots(selectedTenant);
        setItems(data.items ?? []);
        setTenantErrors(data.pagination?.tenantErrors ?? []);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 403 || e.status === 501)) {
          setUnavailable(true);
          setItems([]);
        } else {
          message.error(e instanceof Error ? e.message : '加载失败');
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    setUnavailable(false);
    try {
      const data = await snapshotApi.list();
      setItems(data.items ?? []);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 403 || e.status === 501)) {
        setUnavailable(true);
        setItems([]);
      } else {
        message.error(e instanceof Error ? e.message : 'Failed to load');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [user?.role, selectedTenant]);

  useEffect(() => {
    const pending = items.some(
      (item) => item.status?.state === 'Creating' || item.status?.state === 'Deleting',
    );
    if (!pending) return;
    const timer = window.setInterval(() => {
      void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [items, user?.role, selectedTenant]);

  const selectAdminTenant = (tenant: string) => {
    const next = new URLSearchParams(searchParams);
    if (tenant === ALL_TENANTS) next.delete('tenant');
    else next.set('tenant', tenant);
    setSearchParams(next);
  };

  const onDelete = (id: string) => {
    Modal.confirm({
      title: 'Delete snapshot?',
      okType: 'danger',
      onOk: async () => {
        try {
          const row = items.find((item) => item.id === id);
          if (user?.role === 'admin') {
            if (!row?.tenant) {
              message.error('这条快照没有租户，无法删除');
              return;
            }
            await adminApi.deleteSnapshot(id, row.tenant);
          } else {
            await snapshotApi.remove(id);
          }
          message.success('Deleted');
          await load();
        } catch (e) {
          message.error(e instanceof Error ? e.message : 'Failed to delete');
        }
      },
    });
  };

  const loadSandboxes = async (tenant?: string) => {
    setSandboxesLoading(true);
    try {
      const data =
        user?.role === 'admin'
          ? await adminApi.sandboxes({ tenant, state: 'Running', pageSize: 200 })
          : await sandboxApi.list({ state: 'Running', pageSize: 200 });
      setSandboxOptions(
        (data.items ?? [])
          .filter((sandbox: Sandbox) => sandbox.status?.state === 'Running')
          .map((sandbox: Sandbox) => ({
            value: sandbox.id,
            label: sandboxDisplayName(sandbox),
          })),
      );
    } catch (e) {
      setSandboxOptions([]);
      message.error(e instanceof Error ? e.message : '加载沙箱失败');
    } finally {
      setSandboxesLoading(false);
    }
  };

  const openCreate = async () => {
    setSandboxOptions([]);
    setCreateOpen(true);
    if (user?.role !== 'admin' || selectedTenant) await loadSandboxes(selectedTenant);
  };

  const onCreate = async (values: { sandboxId: string; tenant?: string; name?: string }) => {
    try {
      if (user?.role === 'admin') {
        const tenant = values.tenant || selectedTenant;
        if (!tenant) {
          message.warning('请选择租户');
          return;
        }
        await adminApi.createSnapshot(values.sandboxId.trim(), tenant, values.name ? { name: values.name } : undefined);
      } else {
        await sandboxApi.createSnapshot(values.sandboxId.trim(), values.name ? { name: values.name } : undefined);
      }
      message.success('快照已创建，状态会在列表里更新');
      setCreateOpen(false);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Failed to create');
    }
  };

  const columns: ColumnsType<Snapshot> = [
    ...(user?.role === 'admin'
      ? [
          {
            title: '租户',
            dataIndex: 'tenant',
            width: 140,
            render: (tenant: string | undefined) => <TenantTag tenant={tenant} />,
          } satisfies ColumnsType<Snapshot>[number],
        ]
      : []),
    { title: 'ID', dataIndex: 'id' },
    { title: 'Name', dataIndex: 'name', render: (v) => v ?? '—' },
    { title: 'Source Sandbox', dataIndex: 'sourceSandboxId' },
    {
      title: '状态',
      render: (_, r) => (
        <span>
          <SandboxStateTag state={r.status?.state} />
          {r.status?.message ? (
            <Typography.Text type="secondary" style={{ marginLeft: 8 }}>
              {r.status.message}
            </Typography.Text>
          ) : null}
        </span>
      ),
    },
    {
      title: 'Created At',
      dataIndex: 'createdAt',
      render: (v: string | undefined) => formatDateTime(v),
    },
    {
      title: 'Actions',
      render: (_, r) => (
        <Button danger size="small" onClick={() => onDelete(r.id)}>
          Delete
        </Button>
      ),
    },
  ];

  return (
    <div>
      <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
        <Typography.Title level={4} style={{ margin: 0 }}>
          Snapshots
        </Typography.Title>
        <Space>
          {user?.role === 'admin' && (
            <AdminTenantSelect value={tenantFilter ?? ALL_TENANTS} onChange={selectAdminTenant} width={220} />
          )}
          {(user?.role === 'tenant' || user?.role === 'admin') && (
            <Button type="primary" onClick={() => void openCreate()}>
              创建快照
            </Button>
          )}
        </Space>
      </Space>

      {tenantErrors.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="部分租户的快照没有读到"
          description={
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {tenantErrors.map((error) => (
                <li key={error.tenant}>
                  {error.tenant}: {error.code} — {error.message}
                </li>
              ))}
            </ul>
          }
        />
      )}
      {user?.role === 'admin' && (
        <Typography.Paragraph type="secondary">
          {selectedTenant ? `当前只看租户 ${selectedTenant}。` : '当前展示全部租户。创建快照时再指定租户。'}
        </Typography.Paragraph>
      )}

      {unavailable && (
        <Typography.Paragraph type="secondary">
          The snapshot API is unavailable or not enabled for the current runtime.
        </Typography.Paragraph>
      )}

      <Table rowKey="id" loading={loading} columns={columns} dataSource={items} pagination={false} />

      <Modal
        title="创建快照"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        footer={null}
        destroyOnClose
      >
        <Form
          layout="vertical"
          initialValues={selectedTenant ? { tenant: selectedTenant } : undefined}
          onValuesChange={(changed) => {
            if (typeof changed.tenant === 'string' && changed.tenant) void loadSandboxes(changed.tenant);
          }}
          onFinish={onCreate}
        >
          {user?.role === 'admin' && !selectedTenant && (
            <Form.Item name="tenant" label="租户" rules={[{ required: true, message: '请选择租户' }]}>
              <AdminTenantSelect includeAll={false} onChange={() => undefined} placeholder="选择租户" />
            </Form.Item>
          )}
          <Form.Item name="sandboxId" label="沙箱" rules={[{ required: true, message: '请选择沙箱' }]}>
            <Select
              showSearch
              loading={sandboxesLoading}
              options={sandboxOptions}
              optionFilterProp="label"
              placeholder={sandboxesLoading ? '正在加载运行中的沙箱' : '选择运行中的沙箱'}
              notFoundContent="没有运行中的沙箱"
            />
          </Form.Item>
          <Form.Item name="name" label="名称（可选）">
            <Input placeholder="不填则由服务端生成" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            Create
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
