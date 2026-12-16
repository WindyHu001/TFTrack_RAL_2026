import torch
from mmengine.model import BaseModel
from datasets.metrics import estimateOverlap, estimateAccuracy
import numpy as np
from datasets import points_utils
from nuscenes.utils import geometry_utils
from mmengine.registry import MODELS
import numpy as np
import os
import time
import copy

@MODELS.register_module()
class P2PVoxel(BaseModel):

    def __init__(self,
                 backbone=None,
                 fuser=None,
                 head=None,
                 cfg=None):
        super().__init__()
        self.config = cfg
        self.backbone = MODELS.build(backbone)
        self.fuse = MODELS.build(fuser)
        self.head = MODELS.build(head)
        self.empty_point = np.zeros((1, 3), dtype='float32')
        # self._cum_frames = 0
        # self._cum_time = 0.0
        # self._time_backbone = 0.0   # three timers
        # self._time_fuse     = 0.0
        # self._time_head     = 0.0
        # self._module_calls  = 0 

    def forward(self,
                inputs,
                data_samples=None,
                mode: str = 'predict',
                **kwargs):
        if mode == 'loss':
            return self.loss(inputs, data_samples)
        elif mode == 'predict':
            return self.predict(inputs)
        else:
            raise RuntimeError(f'Invalid mode "{mode}". '
                               'Only supports loss, predict and tensor mode')

    def get_feats(self, inputs):
        this_points = inputs['this_points']
        stack_feats = self.backbone(this_points)

        cat_feats = self.fuse(stack_feats)
        if self.config.box_aware:
            wlh = torch.stack(inputs['wlh']) if isinstance(inputs['wlh'], list) \
                else inputs['wlh'].unsqueeze(0)
            results = self.head(cat_feats, wlh)
        else:
            results = self.head(cat_feats)

        return results

    @torch.no_grad()
    def inference(self, inputs):
        results = self.get_feats(inputs)
        coors = results['coors'][0]
        if self.config.use_rot:
            rot = results['rotation'][0]
            return coors, rot
        return coors

    def loss(self, inputs, data_samples):
        results = self.get_feats(inputs)
        losses = dict()
        losses.update(self.head.loss(results, data_samples))

        return losses

    def predict(self, inputs):
        ious = []
        distances = []
        results_bbs = []
        total_time = 0.0
        total_frames = 0

        for frame_id in range(len(inputs)):
            this_bb = inputs[frame_id]["3d_bbox"]

            if frame_id == 0:
                results_bbs.append(this_bb)
                last_coors = np.array([0., 0.])
            else:
                start = time.time()
                data_dict, ref_bb, flag = self.build_input_dict(
                    inputs, frame_id, results_bbs)
                if flag:
                    torch.cuda.synchronize()
                    

                    if self.config.use_rot:
                        coors, rot = self.inference(data_dict)
                        rot = float(rot)
                    else:
                        coors = self.inference(data_dict)
                        rot = 0.0

                    torch.cuda.synchronize()
                    end = time.time()
                    total_time += (end - start)
                    total_frames += 1

                    coors_x, coors_y, coors_z = map(float, coors[:3])
                    last_coors = np.array([coors_x, coors_y])
                    candidate_box = points_utils.getOffsetBB(
                        ref_bb, [coors_x, coors_y, coors_z, rot],
                        degrees=True, use_z=True, limit_box=False)
                else:
                    candidate_box = points_utils.getOffsetBB(
                        ref_bb, [last_coors[0], last_coors[1], 0, 0],
                        degrees=True, use_z=True, limit_box=False)

                results_bbs.append(candidate_box)

            this_overlap = estimateOverlap(
                this_bb, results_bbs[-1], dim=3, up_axis=[0,0,1])
            this_accuracy = estimateAccuracy(
                this_bb, results_bbs[-1], dim=3, up_axis=[0,0,1])
            ious.append(this_overlap)
            distances.append(this_accuracy)
        return ious, distances
    
    def build_input_dict(self, sequence, frame_id, results_bbs):
        assert frame_id > 0, "no need to construct an input_dict at frame 0"

        this_frame = sequence[frame_id]
        this_pc = this_frame['pc']
        ref_box = results_bbs[-1]

        this_frame_pc = points_utils.crop_pc_in_range(this_pc, ref_box, self.config.point_cloud_range)
        this_points = this_frame_pc.points.T
        # if this_points.shape[1] == 3:
        #     this_points = np.pad(this_points, ((0, 0), (0, 1)), mode='constant', constant_values=0.0) 
        if self.config.post_processing is True:
            ref_bb = points_utils.transform_box(ref_box, ref_box)
            if this_points.shape[0] < 25 and frame_id < 15:
                flag = False
            else:
                flag = True
        else:
            flag = True

        if this_points.shape[0] < 1:
            this_points = self.empty_point

        device = torch.device('cuda')  
        dtype = torch.float32
        #this_points[:, 3] *= 255

        this_points_tensor = torch.from_numpy(this_points).to(device=device, dtype=dtype)
        wlh_tensor = torch.tensor(ref_box.wlh, device=device, dtype=dtype)



        data_dict = {
            'this_points': [this_points_tensor],
            'wlh': wlh_tensor
        }

        return data_dict, results_bbs[-1], flag