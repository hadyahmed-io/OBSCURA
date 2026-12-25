import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { computeVirtualWindow, Modal, VirtualList } from '@obscura/ui';

describe('@obscura/ui VirtualList & Modal accessibility', () => {
  it('computes exact virtual scroll windows and clamps bounds safely', () => {
    expect(
      computeVirtualWindow({
        itemCount: 0,
        itemHeight: 40,
        scrollTop: 0,
        viewportHeight: 400,
      }),
    ).toEqual({ startIndex: 0, endIndex: -1, offsetTop: 0, totalHeight: 0 });

    const topWin = computeVirtualWindow({
      itemCount: 2000,
      itemHeight: 50,
      scrollTop: 0,
      viewportHeight: 500,
      overscan: 3,
    });
    expect(topWin.startIndex).toBe(0);
    expect(topWin.endIndex).toBe(13);
    expect(topWin.totalHeight).toBe(100_000);

    const midWin = computeVirtualWindow({
      itemCount: 2000,
      itemHeight: 50,
      scrollTop: 25_000, // item 500
      viewportHeight: 500,
      overscan: 2,
    });
    expect(midWin.startIndex).toBe(498);
    expect(midWin.endIndex).toBe(512);
    expect(midWin.offsetTop).toBe(498 * 50);
  });

  it('virtualizes 2,000 items down to a small DOM window and updates on scroll', () => {
    const items = Array.from({ length: 2000 }, (_, i) => ({
      id: `row-${i}`,
      label: `Evidence Record #${i}`,
    }));

    render(
      <VirtualList
        items={items}
        itemHeight={40}
        height={400}
        overscan={2}
        virtualizeAbove={30}
        aria-label="Virtualized evidence list"
        getKey={(item) => item.id}
        renderItem={(item) => <div>{item.label}</div>}
      />,
    );

    const list = screen.getByRole('list', { name: 'Virtualized evidence list' });
    const renderedInitial = screen.getAllByRole('listitem');
    expect(renderedInitial.length).toBeLessThan(20);
    expect(screen.getByText('Evidence Record #0')).toBeInTheDocument();
    expect(screen.queryByText('Evidence Record #1500')).not.toBeInTheDocument();

    // Scroll down to row ~1500
    fireEvent.scroll(list, { target: { scrollTop: 1500 * 40 } });
    expect(screen.getByText('Evidence Record #1500')).toBeInTheDocument();
    expect(screen.queryByText('Evidence Record #0')).not.toBeInTheDocument();
  });

  it('closes Modal on Escape key and marks ARIA dialog semantics', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Forensic Verification Dialog">
        <button type="button">Primary Action</button>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Forensic Verification Dialog' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
