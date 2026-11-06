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

import { Button, Form, Input, Modal, Select, Space, Table, Typography, message } from 'antd';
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
  const [searchParams, setSearchParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const adminTenant = user?.role === 'admin' ? searchParams.get('tenant') || undefined : undefined;
  const [sandboxOptions, setSandboxOptions] = useState<{ label: string; value: string }[]>([]);
  const [sandboxesLoading, setSandboxesLoading] = useState(false);

  const load = async () => {
    if (user?.role === 'admin') {
      if (!adminTenant) {
        setItems([]);
        return;
      }
      setLoading(true);
      setUnavailable(false);
      try {
        const data = await adminApi.listSnapshots(adminTenant);
        setItems(data.items ?? []);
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
  }, [user?.role, adminTenant]);

  useEffect(() => {
    const pending = items.some(
      (item) => item.status?.state === 'Creating' || item.status?.state === 'Deleting',
    );
    if (!pending) return;
    const timer = window.setInterval(() => {
      void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [items, user?.role, adminTenant]);

  const selectAdminTenant = (tenant: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('tenant', tenant);
    setSearchParams(next);
  };

  const onDelete = (id: string) => {
    Modal.confirm({
      title: 'Delete snapshot?',
      okType: 'danger',
      onOk: async () => {
        try {
          if (user?.role === 'admin' && adminTenant) {
            await adminApi.deleteSnapshot(id, adminTenant);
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

  const openCreate = async () => {
    setCreateOpen(true);
    if (user?.role !== 'admin' || !adminTenant) return;
    setSandboxesLoading(true);
    try {
      const data = await adminApi.sandboxes({ tenant: adminTenant, pageSize: 200 });
      setSandboxOptions(
        (data.items ?? []).map((sandbox: Sandbox) => ({
          value: sandbox.id,
          label: `${sandboxDisplayName(sandbox)} · ${sandbox.status?.state ?? '未知'}`,
        })),
      );
    } catch (e) {
      setSandboxOptions([]);
      message.error(e instanceof Error ? e.message : '加载沙箱失败');
    } finally {
      setSandboxesLoading(false);
    }
  };

  const onCreate = async (values: { sandboxId: string; name?: string }) => {
    try {
      if (user?.role === 'admin') {
        if (!adminTenant) {
          message.warning('Select a tenant');
          return;
        }
        await adminApi.createSnapshot(values.sandboxId.trim(), adminTenant, values.name ? { name: values.name } : undefined);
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
            <AdminTenantSelect
              includeAll={false}
              value={adminTenant}
              onChange={selectAdminTenant}
              placeholder="选择租户"
              width={220}
            />
          )}
          {(user?.role === 'tenant' || (user?.role === 'admin' && adminTenant)) && (
            <Button type="primary" onClick={() => void openCreate()}>
              创建快照
            </Button>
          )}
        </Space>
      </Space>

      {user?.role === 'admin' && !adminTenant && (
        <Typography.Paragraph type="secondary">
          先选择租户。未选择时列表保持为空，不代表没有生成快照。
        </Typography.Paragraph>
      )}
      {user?.role === 'admin' && adminTenant && !loading && items.length === 0 && !unavailable && (
        <Typography.Paragraph type="secondary">租户 {adminTenant} 还没有快照。</Typography.Paragraph>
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
        <Form layout="vertical" onFinish={onCreate}>
          {user?.role === 'admin' ? (
            <Form.Item name="sandboxId" label="沙箱" rules={[{ required: true, message: '请选择沙箱' }]}>
              <Select
                showSearch
                loading={sandboxesLoading}
                options={sandboxOptions}
                optionFilterProp="label"
                placeholder={sandboxesLoading ? '正在加载沙箱' : '选择要做快照的沙箱'}
                notFoundContent="该租户下没有沙箱"
              />
            </Form.Item>
          ) : (
            <Form.Item name="sandboxId" label="沙箱 ID" rules={[{ required: true, whitespace: true, message: '请填写沙箱 ID' }]}>
              <Input />
            </Form.Item>
          )}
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
